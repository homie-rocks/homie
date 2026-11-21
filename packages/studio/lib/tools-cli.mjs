import {localCredential} from './local-test.mjs';
import {existsSync,mkdirSync,writeFileSync,readFileSync,chmodSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
export function newTool(root,name,{app=null}={}) {
  if(!/^[a-z][a-z0-9-]{0,39}$/.test(name??'') || app!==null&&!/^[a-z][a-z0-9-]{0,39}$/.test(app))throw new Error('name uses lowercase letters, numbers and hyphens');
  if(app&&!existsSync(join(root,'apps',app,'app.json')))throw new Error('unknown app');
  const file=join(root,...(app?['apps',app,'tools']:['tools']),name+'.ts');if(existsSync(file))throw new Error('tool already exists');
  mkdirSync(dirname(file),{recursive:true});writeFileSync(file,`import { defineTool } from '@homie-rocks/studio/tools';\n\nexport default defineTool<{ message: string }>({\n  name: '${name.replaceAll('-','_')}',\n  description: 'Describe what this tool does and when to use it.',\n  audience: ${app?JSON.stringify({app,role:'staff'}):"'owner'"},\n  annotations: { readOnlyHint: true },\n  inputSchema: { type: 'object', properties: { message: { type: 'string', maxLength: 200 } }, required: ['message'], additionalProperties: false },\n  async handler({ message }, context) {\n    return { message, by: context.caller.id };\n  },\n});\n`);
  return {ok:true,command:'tool new',file,next:'Edit the definition, then homie-studio dev. Call it with homie-studio tool call '+name.replaceAll('-','_')+' --input \'{"message":"Hello"}\' --url http://localhost:8787'};
}
/**
 * A PREVIEW ADDRESS CARRIES ITS OWN CAPABILITY: `/__homie_preview/<token>/…` in the path, or `?homie_preview=<token>`
 * (managed's preview-access.mjs serves every request under it, and the host rewrites the studio's own links to it).
 * The token IS the permission, so a tool pointed at one is already allowed in: it needs no bearer, and therefore no
 * OAuth discovery and no Dynamic Client Registration, which a preview host does not offer — asking for them turned a
 * check of a preview into `Dynamic Client Registration rejected (HTTP 403)`. It is decided from the ADDRESS's shape,
 * never from a flag: a flag someone forgets is a check that silently stops checking.
 * Returns `{ origin, path, token }` (`path` is the base to append `/mcp` to), or null for an ordinary address.
 */
export function previewBase(site) {
  let url;try{url=new URL(String(site));}catch{return null;}
  const shape=/^\/__homie_preview\/([A-Za-z0-9._~-]{8,})(?:\/|$)/.exec(url.pathname);
  if(shape)return {origin:url.origin,path:`/__homie_preview/${shape[1]}`,token:shape[1]};
  const query=url.searchParams.get('homie_preview');
  if(query&&/^[A-Za-z0-9._~-]{8,}$/.test(query))return {origin:url.origin,path:`/__homie_preview/${query}`,token:query};
  return null;
}
/** The studio's MCP endpoint for an address: a preview keeps its capability in the path, everything else is `/mcp`. */
export function mcpUrlFor(site) {
  const preview=previewBase(site);
  return preview?new URL(`${preview.path}/mcp`,preview.origin):new URL('/mcp',site);
}
/** The official SDK owns discovery, registration, PKCE, refresh and issuer checks. */
export async function connectToolClient(root,site,{publicOnly=false,open=defaultOpen,log=()=>{}}={}) {
  const {Client,StreamableHTTPClientTransport,auth}=await import('mcp-studio-client');
  const url=mcpUrlFor(site);if(url.protocol!=='https:'&&!['localhost','127.0.0.1','[::1]'].includes(url.hostname))throw new Error('Use HTTPS, or localhost for local development');
  const client=new Client({name:'Homie studio tool CLI',version:'1.0.0'});
  const fetch=startupFetch({log});
  if(publicOnly){await client.connect(new StreamableHTTPClientTransport(url,{fetch}));return client;}
  const secret=localCredential(root,url);
  if(secret){await client.connect(new StreamableHTTPClientTransport(url,{fetch,requestInit:{headers:{authorization:`Bearer ${secret}`}}}));return client;}
  // A token-scoped preview is its own capability (previewBase): connect at its own path, with no bearer and no
  // OAuth at all. Registration here would ask a host that only answers reads, and refuse before the check began.
  if(previewBase(site)){log('Preview address: its token is the permission, so no OAuth registration.');await client.connect(new StreamableHTTPClientTransport(url,{fetch}));return client;}
  const file=join(root,'.studio','mcp',Buffer.from(url.origin).toString('base64url')+'.json');
  let state={};try{state=JSON.parse(readFileSync(file,'utf8'));}catch{}
  // Credentials without an issuer predate the SDK's OAuth binding fix; reconnect safely.
  if((state.tokens&&!state.tokens.issuer)||(state.client&&!state.client.issuer))state={};
  const save=()=>{mkdirSync(dirname(file),{recursive:true});writeFileSync(file,JSON.stringify(state),{mode:0o600});chmodSync(file,0o600);};
  let accept;const returned=new Promise(resolve=>{accept=resolve;});
  const csrf=randomUUID();
  const server=createServer((req,res)=>{const back=new URL(req.url,'http://localhost');if(back.pathname!=='/callback'||back.searchParams.get('state')!==csrf){res.writeHead(400);res.end('Invalid callback');return;}res.end('Your AI is connected. You can close this tab.');accept(back);});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const redirect=`http://127.0.0.1:${server.address().port}/callback`;
  const provider={redirectUrl:redirect,clientMetadata:{client_name:'Homie studio tool CLI',redirect_uris:[redirect],grant_types:['authorization_code','refresh_token'],response_types:['code'],token_endpoint_auth_method:'none'},state:()=>csrf,
    clientInformation:()=>state.client,saveClientInformation:v=>{state.client=v;save();},tokens:()=>state.tokens,saveTokens:v=>{state.tokens=v;save();},
    codeVerifier:()=>state.verifier,saveCodeVerifier:v=>{state.verifier=v;save();},
    discoveryState:()=>state.discovery,saveDiscoveryState:v=>{state.discovery=v;save();},
    invalidateCredentials:scope=>{if(scope==='all')state={};else {delete state[scope==='tokens'?'tokens':scope];if(scope==='tokens')delete state.client;}save();},
    redirectToAuthorization:async u=>{log('Approve this connection in your browser.');await open(u.href);},
  };
  try{
    // A new loopback port needs a matching registered redirect; refresh still uses the prior client.
    if(!state.tokens){delete state.client;delete state.discovery;}
    const result=await auth(provider,{serverUrl:url,scope:'studio offline_access'});
    if(result==='REDIRECT'){
      let timer;const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Browser approval timed out')),300000);});
      const back=await Promise.race([returned,timeout]).finally(()=>clearTimeout(timer));
      if(back.searchParams.has('error'))throw new Error('Connection declined');
      await auth(provider,{serverUrl:url,authorizationCode:back.searchParams.get('code'),iss:back.searchParams.get('iss')??undefined});
    }
    await client.connect(new StreamableHTTPClientTransport(url,{fetch,authProvider:provider}));return client;
  }finally{server.close();}
}
function defaultOpen(url){const cmd=process.platform==='darwin'?'open':process.platform==='win32'?'explorer':'xdg-open';const child=spawn(cmd,[url],{stdio:'ignore',detached:true});child.unref();}
export async function toolCommand(root,sub,positional,flags,{log=()=>{}}={}) {
  if(sub==='new')return newTool(root,positional[2],{app:flags.get('app')??null});
  if(!['call','list'].includes(sub))throw new Error('Use tool new <name>, tool list, or tool call <name> --input <JSON>');
  const client=await connectToolClient(root,flags.get('url')??'http://localhost:8787',{publicOnly:flags.has('public'),log});
  try{const result=sub==='list'?await client.listTools():await client.callTool({name:positional[2],arguments:JSON.parse(flags.get('input')??'{}')});return {ok:result.isError!==true,command:'tool '+sub,result,...(result.isError?{why:'The tool refused or failed; see its result.'}:{})};}finally{await client.close();}
}

/** A new Worker can briefly return Cloudflare 1042 before MCP starts. */
export function startupFetch({fetch: send=globalThis.fetch,log=()=>{},sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}) {
  return async(input,init)=>{
    const request=new Request(input,init);
    for(let attempt=0;;attempt++) {
      const response=await send(request.clone());
      if(response.status!==500 || attempt>=3)return response;
      const reader=response.clone().body?.getReader();
      let text='';
      if(reader)try {
        const decoder=new TextDecoder();
        while(text.length<4096) {const {value,done}=await reader.read();if(done)break;text+=decoder.decode(value).slice(0,4096-text.length);}
      }finally{void reader.cancel().catch(()=>{});}
      if(!/error code:\s*1042\b/i.test(text))return response;
      log(`Cloudflare 1042 during Worker startup; retrying MCP (${attempt+1}/3).`);
      await response.body?.cancel();
      await sleep(250*2**attempt);
    }
  };
}
