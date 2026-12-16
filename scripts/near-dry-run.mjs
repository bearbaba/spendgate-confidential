// Real NEAR Intents 1Click dry-run: signed quote, dry:true, no deposit address, no funds move.
// Confidential quotes need an authenticated JWT (API returns 401 without one) — production
// sends confidentiality:"basic" with the partner token held server-side.
const body={dry:true,swapType:'EXACT_INPUT',slippageTolerance:100,
 originAsset:'nep141:eth-0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48.omft.near',depositType:'ORIGIN_CHAIN',
 destinationAsset:'nep141:wrap.near',amount:'10000000',
 refundTo:'0x0000000000000000000000000000000000000001',refundType:'ORIGIN_CHAIN',
 recipient:'intents.near',recipientType:'DESTINATION_CHAIN',
 deadline:new Date(Date.now()+2*3600e3).toISOString(),quoteWaitingTimeMs:3000};
const r=await fetch('https://1click.chaindefuser.com/v0/quote',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
const j=await r.json();
if(!j.quote){console.error('QUOTE FAILED',j);process.exit(1)}
console.log(`DRY QUOTE OK ${j.quote.amountInFormatted} USDC -> ${j.quote.amountOutFormatted} wNEAR ($${j.quote.amountOutUsd}) est ${j.quote.timeEstimate}s sig ${j.signature.slice(0,24)}... ts ${j.timestamp}`);
