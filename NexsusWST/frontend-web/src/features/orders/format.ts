import type {Order} from "@/services/orders";
export function channelLabel(channel?:string){if(!channel)return "—";return ({mercadolibre:"Mercado Libre",shopify:"Shopify"} as Record<string,string>)[channel]??channel.charAt(0).toUpperCase()+channel.slice(1)}
const capitalize=(value:string)=>value.charAt(0).toUpperCase()+value.slice(1);
export const DISPATCH_LABELS:Record<string,string>={domicilio:"Despacho a domicilio",retiro_oficina:"Retiro en oficina del courier",express:"Express (mismo día)"};
export function dispatchLabel(dispatchType?:string){if(!dispatchType)return "—";return DISPATCH_LABELS[dispatchType]??capitalize(dispatchType.replaceAll("_"," "))}
export function warehouseLabel(warehouse?:string){return warehouse?capitalize(warehouse):"—"}
export const ORIGIN_OPTIONS=[{value:"manual",label:"Orden manual"},{value:"bulk",label:"Carga masiva"},{value:"mercadolibre",label:"Mercado Libre"},{value:"shopify",label:"Shopify"}];
export const SITUATION_LABELS:Record<string,string>={en_cola:"En cola",invas_agotado:"Invas agotó reintentos",fuera_corte:"Fuera de corte",sin_regla:"Sin regla que calce"};
// Mismo límite que el servidor (domain.MaxAddressLine). Se avisa en vez de recortar lo que se pega.
export const MAX_ADDRESS=200;
export const ADDRESS_TOO_LONG=`Máximo ${MAX_ADDRESS} caracteres.`;
export const DOCUMENT_KINDS:Record<string,string>={factura:"Factura",boleta:"Boleta",guia_despacho:"Guía de despacho",etiqueta:"Etiqueta",otro:"Otro"};
export function originLabel(order:Pick<Order,"source"|"channel">){return order.source==="manual"?"Orden manual":order.source==="bulk"?"Carga masiva":channelLabel(order.channel)}
// «user:{id} {nombre}» sin expresión regular (SonarQube S8786: \d+ seguido de .* retrocede).
function userActor(value:string){if(!value.startsWith("user:"))return null;const rest=value.slice(5);let end=0;while(end<rest.length&&rest[end]>="0"&&rest[end]<="9")end++;if(end===0)return null;return {id:rest.slice(0,end),name:rest.slice(end).trim()}}
// Actor de un evento: «user:{id} {nombre}» (API), «system:…», «Sistema» o «Invas» (procesos), o un nombre suelto.
export function actorName(raw?:string){const value=(raw??"").trim();const user=userActor(value);if(user)return user.name||`Usuario #${user.id}`;return !value||/^system:/i.test(value)||/^(sistema|invas|worker)$/i.test(value)?"Sistema":value}
