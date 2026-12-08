// WBNB (wrapped BNB, 1:1) on BNB Chain, shared by Souk Barter top-ups and Souk Bids. Both contracts pull WBNB from
// the payer's allowance straight to the other party at settlement, so a plan that needs WBNB returns at most two
// prep steps: wrap the shortfall (deposit, value = shortfall) and approve the spender. Nothing here signs or sends.
import { encodeFunctionData, formatEther, type Address, type Hex, type PublicClient } from "viem";

export const WBNB_BSC = "0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c" as Address;

export const wbnbAbi = [
  { type: "function", name: "deposit", stateMutability: "payable", inputs: [], outputs: [] },
  { type: "function", name: "withdraw", stateMutability: "nonpayable", inputs: [{ name: "wad", type: "uint256" }], outputs: [] },
  { type: "function", name: "approve", stateMutability: "nonpayable", inputs: [{ name: "guy", type: "address" }, { name: "wad", type: "uint256" }], outputs: [{ type: "bool" }] },
  { type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ type: "address" }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "allowance", stateMutability: "view", inputs: [{ type: "address" }, { type: "address" }], outputs: [{ type: "uint256" }] },
] as const;

export const depositData = () => encodeFunctionData({ abi: wbnbAbi, functionName: "deposit" });
export const wbnbApproveData = (spender: Address, amount: bigint) =>
  encodeFunctionData({ abi: wbnbAbi, functionName: "approve", args: [spender, amount] });

export type WbnbPrep = {
  balance: bigint;
  allowance: bigint;
  bnb: bigint;
  /** WBNB to wrap now (0 if the balance already covers `need`). */
  wrap: bigint;
  /** Allowance to set (null if the current allowance already covers `need`). */
  approve: bigint | null;
  steps: { label: string; to: Address; data: Hex; value: bigint }[];
};

/**
 * What `who` must do so `spender` can pull `need` WBNB. `approveTo` is the allowance to set when one is needed
 * (pass the total of every open commitment to that spender so new approvals don't strand older offers or bids).
 */
export async function wbnbPrep(
  client: PublicClient,
  wbnb: Address,
  who: Address,
  spender: Address,
  need: bigint,
  approveTo: bigint = need,
  spenderName = "Souk",
): Promise<WbnbPrep> {
  const [balance, allowance, bnb] = await Promise.all([
    client.readContract({ address: wbnb, abi: wbnbAbi, functionName: "balanceOf", args: [who] }),
    client.readContract({ address: wbnb, abi: wbnbAbi, functionName: "allowance", args: [who, spender] }),
    client.getBalance({ address: who }),
  ]);
  const wrap = balance >= need ? 0n : need - balance;
  const target = approveTo > need ? approveTo : need;
  const approve = allowance >= target ? null : target;
  const steps: WbnbPrep["steps"] = [];
  if (wrap > 0n) steps.push({ label: `Wrap ${formatEther(wrap)} BNB into WBNB (1:1; unwrap any time)`, to: wbnb, data: depositData(), value: wrap });
  if (approve !== null) {
    steps.push({ label: `Let ${spenderName} use up to ${formatEther(approve)} WBNB from this wallet (it stays in your wallet until a trade settles)`, to: wbnb, data: wbnbApproveData(spender, approve), value: 0n });
  }
  return { balance, allowance, bnb, wrap, approve, steps };
}
