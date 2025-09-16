// swap.js
// Jupiter: quote -> swapTransaction 生成 -> 署名送信 -> 確認 まで
// Docs: https://dev.jup.ag/docs/api/swap-api/swap

import "dotenv/config";
import bs58 from "bs58";
import {
  Connection,
  Keypair,
  VersionedTransaction,
  sendAndConfirmRawTransaction,
  LAMPORTS_PER_SOL,
} from "@solana/web3.js";

// ====== 設定（必要に応じて変更） ======
const RPC_URL = process.env.RPC_URL || "https://api.mainnet-beta.solana.com";

// 入出力トークン（Mint）
const SOL_MINT = "So11111111111111111111111111111111111111112"; // wSOL (wrap/unwrap 可能)
const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

// スワップしたい量（ここでは 0.1 SOL を例に）
const INPUT_MINT = SOL_MINT;
const OUTPUT_MINT = USDC_MINT;
const INPUT_AMOUNT_SOL = 0.01; // 0.1 SOL
const SLIPPAGE_BPS = 50; // 0.5%

// ====== ウォレット読み込み ======
function loadKeypairFromEnvBase58() {
  try {
    const base58str = process.env.WALLET_SECRET_KEY_BASE58;
    if (!base58str)
      throw new Error("WALLET_SECRET_KEY_BASE58 が設定されていません");
    const secretKey = bs58.decode(base58str);
    return Keypair.fromSecretKey(secretKey);
  } catch (e) {
    console.error("秘密鍵のロードに失敗しました:", e.message);
    throw e;
  }
}

const wallet = loadKeypairFromEnvBase58();

const connection = new Connection(RPC_URL, "confirmed");

// ====== Jupiter API ======
const JUP_QUOTE_URL = "https://quote-api.jup.ag/v6/quote";
const JUP_SWAP_URL = "https://quote-api.jup.ag/v6/swap";

/**
 * 見積もり（quote）を取得
 */
async function getQuote({ inputMint, outputMint, amount, slippageBps }) {
  const url = new URL(JUP_QUOTE_URL);
  url.searchParams.set("inputMint", inputMint);
  url.searchParams.set("outputMint", outputMint);
  url.searchParams.set("amount", amount.toString()); // 入力トークンの最小単位（SOL/wSOL は 1e9）
  url.searchParams.set("slippageBps", slippageBps.toString());
  // よく使うオプション（必要に応じて）
  // url.searchParams.set('exactIn', 'true'); // 既定: ExactIn
  // url.searchParams.set('platformFeeBps', '0');

  const res = await fetch(url.toString());
  if (!res.ok) {
    throw new Error(`Quote API error: ${res.status} ${await res.text()}`);
  }
  return res.json();
}

/**
 * スワップトランザクション生成（/swap）
 * quoteResponse と userPublicKey を渡すと、base64 のトランザクションが返る
 */
async function getSwapTransaction({ quoteResponse, userPublicKey }) {
  const body = {
    quoteResponse,
    userPublicKey,
    wrapAndUnwrapSol: true, // SOL を自動 wrap/unwrap
    asLegacyTransaction: false, // v0 Tx を推奨
    dynamicComputeUnitLimit: true, // 自動で CU を見積もる
    prioritizationFeeLamports: "auto", // 手数料市場に合わせて自動
    // useSharedAccounts: true,              // 既定 true（用途に応じて）
    // destinationWallet: userPublicKey,     // 受取先変更したい場合は指定
  };

  const res = await fetch(JUP_SWAP_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    throw new Error(`Swap API error: ${res.status} ${await res.text()}`);
  }
  return res.json();
}

/**
 * base64 の v0 取引をデシリアライズして署名・ブロードキャスト
 */
async function signAndSend({ swapTransaction }) {
  const txBuf = Buffer.from(swapTransaction, "base64");
  const tx = VersionedTransaction.deserialize(txBuf);

  // 署名
  tx.sign([wallet]);

  // 送信＆確定待ち
  const sig = await sendAndConfirmRawTransaction(connection, tx.serialize(), {
    skipPreflight: false,
    commitment: "confirmed",
  });

  return sig;
}

(async () => {
  try {
    console.log("=== Jupiter Swap Demo ===");
    console.log("Wallet:", wallet.publicKey.toBase58());

    // 1) 見積もり取得
    const amountInAtomic =
      INPUT_MINT === SOL_MINT
        ? BigInt(Math.floor(INPUT_AMOUNT_SOL * LAMPORTS_PER_SOL)) // SOL/wSOL は 9桁
        : (() => {
            throw new Error(
              "このサンプルは SOL→USDC を想定。別トークンは各トークンの decimals で換算してください。"
            );
          })();

    const quote = await getQuote({
      inputMint: INPUT_MINT,
      outputMint: OUTPUT_MINT,
      amount: amountInAtomic,
      slippageBps: SLIPPAGE_BPS,
    });

    if (!quote || !quote.outAmount) {
      throw new Error("有効な見積もりが取得できませんでした。");
    }

    console.log("Quote outAmount:", quote.outAmount);
    console.log("Route hops:", quote.routePlan?.length ?? 0);
    console.log("Expected USD value:", quote.swapUsdValue);

    // 2) /swap で署名用トランザクションを生成
    const swapResp = await getSwapTransaction({
      quoteResponse: quote,
      userPublicKey: wallet.publicKey.toBase58(),
    });

    if (!swapResp.swapTransaction) {
      console.error("Swap response:", swapResp);
      throw new Error("swapTransaction が返りませんでした。");
    }

    // 3) 署名してブロードキャスト
    const sig = await signAndSend({
      swapTransaction: swapResp.swapTransaction,
    });
    console.log("✅ Sent. Signature:", sig);
    console.log(`https://solscan.io/tx/${sig}`);
  } catch (e) {
    console.error("❌ Error:", e.message);
    process.exit(1);
  }
})();
