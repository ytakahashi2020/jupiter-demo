// index.js
(async () => {
  const res = await fetch(
    "https://lite-api.jup.ag/swap/v1/quote?inputMint=So11111111111111111111111111111111111111112&outputMint=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v&amount=100000000&slippageBps=50&restrictIntermediateTokens=true",
    { headers: { Accept: "application/json" } }
  );
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`HTTP ${res.status}: ${text}`);
  }
  const quoteResponse = await res.json();
  console.log(JSON.stringify(quoteResponse, null, 2));
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
