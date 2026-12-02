import {describe,it,expect,vi,beforeEach,afterEach} from 'vitest';
import {createRoot} from 'react-dom/client';
import {act} from 'react';
// DEF-PERF-01: una ráfaga de avisos no debe convertirse en una consulta por aviso.
const h=vi.hoisted(()=>({tickets:0,user:{id:9}}));
vi.mock('@/state/auth',()=>({useAuth:()=>({session:h.user?{user:h.user}:null,companyId:null})}));
vi.mock('@/services/api',()=>({wsUrl:p=>'ws://x'+p,api:async()=>{h.tickets++;return {ticket:'t'}}}));
const sockets=[];class FakeWS{constructor(){sockets.push(this);setTimeout(()=>this.onopen?.(),0)}close(){this.onclose?.()}}
const wait=ms=>act(async()=>{await new Promise(r=>setTimeout(r,ms))});
const send=(msg,n=1)=>act(async()=>{for(let i=0;i<n;i++)sockets.at(-1).onmessage({data:JSON.stringify({...msg,orderId:i+1})})});

let root,el,useOrdersSocket;
// Componente estable: volver a renderizar con otra empresa NO lo desmonta (como al cambiar de empresa en la barra).
function Probe({calls,throttleMs,company}){useOrdersSocket(e=>calls.push({...e,company}),throttleMs);return null}
const mount=async(throttleMs,calls,company=1)=>{
  await act(async()=>root.render(<Probe calls={calls} throttleMs={throttleMs} company={company}/>));await wait(20);
};

describe('useOrdersSocket: agrupación de avisos (DEF-PERF-01)',()=>{
  beforeEach(async()=>{h.user={id:9};vi.stubGlobal('WebSocket',FakeWS);({useOrdersSocket}=await import('@/hooks/useOrdersSocket'));el=document.createElement('div');document.body.append(el);root=createRoot(el)});
  afterEach(async()=>{await act(async()=>root.unmount());el.remove();vi.unstubAllGlobals()});

  it('con intervalo: el primer aviso llega al instante y una ráfaga de 500 se agrupa en UNA llamada final con el último aviso',async()=>{
    const calls=[];await mount(80,calls);
    calls.length=0;await wait(100); // deja pasar el aviso «reconnected» de la apertura
    await send({type:'order.changed',status:'validated'});
    expect(calls.map(c=>c.orderId)).toEqual([1]);
    await send({type:'order.changed',status:'validated'},500);
    expect(calls).toHaveLength(1);
    await wait(120);
    expect(calls).toHaveLength(2);
    expect(calls[1].orderId).toBe(500);
    await wait(120);
    expect(calls).toHaveLength(2); // sin avisos nuevos no hay más llamadas
  });

  it('sin intervalo (campana, detalle de empaque): una llamada por aviso',async()=>{
    const calls=[];await mount(0,calls);
    calls.length=0;
    await send({type:'order.changed',status:'handed_over'},5);
    expect(calls.map(c=>c.orderId)).toEqual([1,2,3,4,5]);
  });

  it('una sola conexión y un solo ticket aunque lleguen muchos avisos',async()=>{
    const before={sockets:sockets.length,tickets:h.tickets};
    const calls=[];await mount(80,calls);
    await send({type:'order.changed',status:'pending'},300);await wait(120);
    expect(sockets.length-before.sockets).toBeLessThanOrEqual(1);
    expect(h.tickets-before.tickets).toBeLessThanOrEqual(1);
  });

  it('al desmontar con una agrupación pendiente no se llama después (temporizador limpio)',async()=>{
    const calls=[];await mount(80,calls);await wait(100);calls.length=0;
    await send({type:'order.changed',status:'pending'},50);
    expect(calls).toHaveLength(1);
    await act(async()=>root.unmount());root=createRoot(el);
    await wait(150);
    expect(calls).toHaveLength(1);
  });

  it('al cerrar sesión se cancela la agrupación pendiente y se cierra la conexión',async()=>{
    const calls=[];await mount(80,calls);await wait(100);calls.length=0;
    await send({type:'order.changed',status:'pending'},50);
    const socket=sockets.at(-1);let closed=false;const close=socket.close.bind(socket);socket.close=()=>{closed=true;close()};
    h.user=null;await mount(80,calls);
    await wait(150);
    expect(calls).toHaveLength(1);
    expect(closed).toBe(true);
  });

  it('al cambiar de empresa dentro del intervalo, la llamada final usa la vista nueva y el último aviso',async()=>{
    const calls=[];await mount(80,calls,1);await wait(100);calls.length=0;
    const before={sockets:sockets.length,tickets:h.tickets};
    await send({type:'order.changed',status:'pending'},20);
    await mount(80,calls,2);
    expect([sockets.length-before.sockets,h.tickets-before.tickets]).toEqual([0,0]); // sin reconexión
    await wait(120);
    expect(calls.map(c=>[c.company,c.orderId])).toEqual([[1,1],[2,20]]);
  });
});

// DEF-PLN-030: un handshake que nunca responde no debe dejar la vista minutos en «Reconectando…».
describe('useOrdersSocket: handshake sin respuesta (DEF-PLN-030)',()=>{
  const opened=[];let hang=true;
  class HangWS{constructor(){opened.push(this);this.closed=false;if(!hang)setTimeout(()=>this.onopen?.(),0)}close(){this.closed=true;setTimeout(()=>this.onclose?.(),0)}}
  const tick=ms=>act(async()=>{await vi.advanceTimersByTimeAsync(ms)});
  beforeEach(async()=>{vi.useFakeTimers();opened.length=0;hang=true;h.user={id:9};vi.stubGlobal('WebSocket',HangWS);({useOrdersSocket}=await import('@/hooks/useOrdersSocket'));el=document.createElement('div');document.body.append(el);root=createRoot(el)});
  afterEach(async()=>{await act(async()=>root.unmount());el.remove();vi.useRealTimers();vi.unstubAllGlobals()});
  const start=async calls=>{await act(async()=>root.render(<Probe calls={calls} throttleMs={0} company={1}/>));await tick(1)};

  it('se abandona a los 10 s y se reintenta una vez, con un ticket nuevo',async()=>{
    const calls=[],before=h.tickets;await start(calls);
    expect(opened).toHaveLength(1);
    await tick(9_900);expect(opened[0].closed).toBe(false);
    hang=false;await tick(200);expect(opened[0].closed).toBe(true);
    await tick(3_100);
    expect(opened).toHaveLength(2);expect(h.tickets-before).toBe(2);
    expect(calls.map(c=>c.type)).toEqual(['reconnected']);
    await tick(60_000); // abierta: ni se cierra ni se abren otras
    expect(opened).toHaveLength(2);expect(opened[1].closed).toBe(false);
  });

  it('si sigue sin responder, como máximo una conexión cada 13 s',async()=>{
    await start([]);await tick(60_000);
    expect(opened.length).toBeLessThanOrEqual(5);
    expect(opened.filter(s=>!s.closed)).toHaveLength(1);
  });

  it('al cerrar sesión durante el handshake no se reintenta',async()=>{
    await start([]);h.user=null;await act(async()=>root.render(<Probe calls={[]} throttleMs={0} company={1}/>));
    await act(async()=>root.unmount());root=createRoot(el);
    await tick(60_000);
    expect(opened).toHaveLength(1);expect(opened[0].closed).toBe(true);
  });
});
