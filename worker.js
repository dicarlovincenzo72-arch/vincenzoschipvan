import { submitEnquiry } from './enquiry.js';

const enc=new TextEncoder();

async function makeToken(secret,expires){
  const key=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const sig=await crypto.subtle.sign('HMAC',key,enc.encode('vincenzos-event-compliance-authorised:'+expires));
  return [...new Uint8Array(sig)].map(b=>b.toString(16).padStart(2,'0')).join('');
}

async function matches(a,b){
  const digest=value=>crypto.subtle.digest('SHA-256',enc.encode(value));
  return crypto.subtle.timingSafeEqual(await digest(a),await digest(b));
}

function cookieValue(request,name){
  const cookie=request.headers.get('Cookie')||'';
  for(const part of cookie.split(';')){
    const [k,...rest]=part.trim().split('=');
    if(k===name)return rest.join('=');
  }
  return '';
}

function redirect(location,headers={}){
  return new Response(null,{status:303,headers:{Location:location,'Cache-Control':'no-store',...headers}});
}

export default {
  async fetch(request,env){
    const url=new URL(request.url);
    if(url.pathname==='/api/enquiry')return submitEnquiry(request,env,url);
    if(url.hostname.toLowerCase()==='www.vincenzoschipvan.com'){
      url.hostname='vincenzoschipvan.com';
      return Response.redirect(url.toString(),308);
    }
    let path;
    try{path=decodeURIComponent(url.pathname).replace(/\/+/g,'/').replace(/\/+$/,'').replace(/\.html$/,'')||'/'}catch{return new Response('Invalid URL',{status:400})}
    const protectedPath=(path==='/event-compliance-documents' || path.startsWith('/event-compliance-documents/')) || path==='/compliance-docs' || path.startsWith('/compliance-docs/');
    const loginPath=path==='/event-compliance-portal/login';

    if(loginPath && request.method==='POST'){
      if(!env.ENQUIRY_LIMIT)return new Response('Please try later.',{status:503});
      const check=await env.ENQUIRY_LIMIT.limit({key:'portal:'+ (request.headers.get('CF-Connecting-IP')||'unknown')});
      if(!check.success)return new Response('Please try again in a minute.',{status:429,headers:{'Retry-After':'60','Cache-Control':'no-store'}});
      if(request.headers.get('Origin') && request.headers.get('Origin')!==url.origin)return new Response('Invalid origin',{status:403});
      let form;
      try{form=await request.formData()}catch{return new Response('Invalid form',{status:400})}
      const submitted=String(form.get('code')||'');
      const secret=env.EVENT_PORTAL_CODE;
      if(!secret)return new Response('Event Compliance Portal is not configured yet.',{status:503});
      if(!await matches(submitted,secret))return redirect('/event-compliance-portal?error=1');
      const expires=Date.now()+28800000;
      const token=expires+'.'+await makeToken(secret,expires);
      return redirect('/event-compliance-documents',{
        'Set-Cookie':`vincenzos_portal=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=28800`,
        'Cache-Control':'no-store'
      });
    }

    if(protectedPath){
      const secret=env.EVENT_PORTAL_CODE;
      if(!secret)return redirect('/event-compliance-portal');
      const actual=cookieValue(request,'vincenzos_portal');
      const expires=Number(actual.split('.')[0]);
      if(!Number.isSafeInteger(expires)||expires<=Date.now()||expires>Date.now()+28800000||
         !await matches(actual,expires+'.'+await makeToken(secret,expires)))return redirect('/event-compliance-portal');
    }

    const response=await env.ASSETS.fetch(request);
    if(!protectedPath)return response;
    const privateResponse=new Response(response.body,response);
    privateResponse.headers.set('Cache-Control','private, no-store');
    privateResponse.headers.set('X-Robots-Tag','noindex, nofollow');
    return privateResponse;
  }
};

