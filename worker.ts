import app from "vinext/server/fetch-handler";
import {processOperationsAlerts} from "./src/lib/marketing/operations-alerts";
import {withCloudflareEnv,withCloudflareRequest,type CloudflareEnvironment} from "./src/lib/cloudflare/context";
const worker={
 ...app,
 fetch(request:Request,env:CloudflareEnvironment,ctx:Parameters<typeof app.fetch>[2]){
  return withCloudflareRequest(env,request,async()=>{
   const url=new URL(request.url);
   if(/^\/admin(?:\/|$)/.test(url.pathname)&&env.A5_STAGING!=='true'&&url.hostname!=='www.a5homeservices.com')return new Response('Not found',{status:404,headers:{'Cache-Control':'no-store'}});
   if(env.A5_WRITE_FREEZE==='true'&&!['GET','HEAD','OPTIONS'].includes(request.method))return new Response('We are completing maintenance. Please try again shortly.',{status:503,headers:{'Retry-After':'300','Cache-Control':'no-store'}});
   const response=await app.fetch(request,env,ctx);
   if(env.A5_STAGING==='true'){const safe=new Response(response.body,response);safe.headers.set('X-Robots-Tag','noindex, nofollow, noarchive');safe.headers.set('Cache-Control','private, no-store');return safe;}
   return response;
  });
 },
 async scheduled(controller:unknown,env:CloudflareEnvironment){
  void controller;
  return withCloudflareEnv(env,async()=>{const result=await processOperationsAlerts(env);console.log('operations-alerts',result);if(result.failed)throw Error('Operations alert delivery requires review');});
 }
};
export default worker;
