// Vitest globalSetup for `*.fork.test.ts`: an anvil fork of BSC mainnet (chain id 56, real Agent ID registry and
// real hackathon NFTs) with Souk freshly deployed from ../contracts/out. Holders are impersonated only locally.
import { spawn, type ChildProcess } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer } from "node:net";
import type { TestProject } from "vitest/node";
import { createPublicClient, createWalletClient, http, type Abi, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { bsc } from "viem/chains";

const REGISTRY = "0x60b9262456de011f7d15a54cdd8c48baaa8b022f";
// anvil's well-known first dev account (public test key, local fork only)
const DEV_KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";

declare module "vitest" {
  export interface ProvidedContext {
    FORK_RPC: string;
    FORK_MARKET: Address;
    FORK_LAUNCHPAD: Address;
  }
}

function artifact(name: string): { abi: Abi; bytecode: Hex } {
  const json = JSON.parse(
    readFileSync(new URL(`../../contracts/out/${name}.sol/${name}.json`, import.meta.url), "utf8"),
  );
  return { abi: json.abi, bytecode: json.bytecode.object };
}

async function waitForRpc(url: string, tries = 60): Promise<void> {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }),
      });
      if (r.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((res) => setTimeout(res, 500));
  }
  throw new Error(`anvil did not start on ${url}`);
}

let anvil: ChildProcess | undefined;

/** A free local port, so a previous run's anvil that is still shutting down never blocks this one. */
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address() as { port: number };
      srv.close(() => resolve(port));
    });
  });
}

export default async function setup(project: TestProject) {
  const forkUrl = process.env.SOUK_FORK_RPC ?? "https://bsc-rpc.publicnode.com";
  const PORT = await freePort();
  const RPC = `http://127.0.0.1:${PORT}`;
  anvil = spawn("anvil", ["--fork-url", forkUrl, "--chain-id", "56", "--port", String(PORT), "--silent"], {
    stdio: "ignore",
  });
  await waitForRpc(RPC);

  const account = privateKeyToAccount(DEV_KEY);
  const wallet = createWalletClient({ account, chain: bsc, transport: http(RPC) });
  const client = createPublicClient({ chain: bsc, transport: http(RPC) });
  const deploy = async (name: string) => {
    const { abi, bytecode } = artifact(name);
    const hash = await wallet.deployContract({ abi, bytecode, args: [REGISTRY] });
    const receipt = await client.waitForTransactionReceipt({ hash });
    if (!receipt.contractAddress) throw new Error(`${name} deploy failed`);
    return receipt.contractAddress.toLowerCase() as Address;
  };

  project.provide("FORK_RPC", RPC);
  project.provide("FORK_MARKET", await deploy("SoukMarket"));
  project.provide("FORK_LAUNCHPAD", await deploy("SoukLaunchpad"));

  return () => {
    anvil?.kill();
  };
}
