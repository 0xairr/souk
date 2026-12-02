// `npm run preview:fork` — the real site against a local fork of BSC mainnet, with Souk deployed and a little real
// activity seeded (real hackathon NFTs listed by their real holders, impersonated ONLY on this local fork).
// Requires `npm run build` first. Ctrl+C stops everything.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  createPublicClient,
  createTestClient,
  createWalletClient,
  encodeAbiParameters,
  erc721Abi,
  http,
  keccak256,
  parseEther,
  toBytes,
  zeroHash,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { bsc } from "viem/chains";

const here = path.dirname(fileURLToPath(import.meta.url));
const web = path.resolve(here, "..");
const contracts = path.resolve(web, "..", "contracts");
const REGISTRY = "0x60b9262456de011f7d15a54cdd8c48baaa8b022f";
const RELAY = "0xdb514d1a00662fda0dc531a4cf69cd908b7e84a9";
const AGENTBADGE = "0x126af9585953004cbb9c5a0b37fc5616dd5f3b43";
const AGENT_AI = "0x17151e925274e878912d339760132e966dee67c3";
const DEV_KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"; // anvil's public dev key

const free = () =>
  new Promise((res) => {
    const s = createServer();
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => res(port));
    });
  });
const art = (name) => JSON.parse(readFileSync(path.join(contracts, "out", `${name}.sol`, `${name}.json`), "utf8"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const anvilPort = await free();
const rpc = `http://127.0.0.1:${anvilPort}`;
const children = [];
children.push(
  spawn("anvil", ["--fork-url", process.env.SOUK_FORK_RPC ?? "https://bsc-rpc.publicnode.com", "--chain-id", "56", "--port", String(anvilPort), "--silent"], { stdio: "ignore" }),
);
const stop = () => {
  for (const c of children) c.kill();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);

const client = createPublicClient({ chain: bsc, transport: http(rpc) });
for (let i = 0; i < 60; i++) {
  try {
    await client.getChainId();
    break;
  } catch {
    await sleep(500);
  }
}
const test = createTestClient({ mode: "anvil", chain: bsc, transport: http(rpc) });
const dev = createWalletClient({ account: privateKeyToAccount(DEV_KEY), chain: bsc, transport: http(rpc) });
const as = async (who) => {
  await test.impersonateAccount({ address: who });
  await test.setBalance({ address: who, value: parseEther("10") });
  return createWalletClient({ account: who, chain: bsc, transport: http(rpc) });
};
const wait = async (hash) => {
  const r = await client.waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw new Error(`tx failed: ${hash}`);
  return r;
};
const deploy = async (name) => {
  const { abi, bytecode } = art(name);
  const r = await wait(await dev.deployContract({ abi, bytecode: bytecode.object, args: [REGISTRY] }));
  return r.contractAddress.toLowerCase();
};

const market = await deploy("SoukMarket");
const launchpad = await deploy("SoukLaunchpad");
const marketAbi = art("SoukMarket").abi;
const launchpadAbi = art("SoukLaunchpad").abi;
const dropAbi = art("SoukDrop").abi;
const listData = (price) => encodeAbiParameters([{ type: "uint8" }, { type: "uint256" }, { type: "bytes32" }], [1, price, zeroHash]);
const ownerOf = (c, id) => client.readContract({ address: c, abi: erc721Abi, functionName: "ownerOf", args: [id] });

// Real holders list their real NFTs (impersonated on this fork only).
const relayHolder = await ownerOf(RELAY, 714n);
const badgeHolder = await ownerOf(AGENTBADGE, 1007n);
await wait(await (await as(relayHolder)).writeContract({ address: RELAY, abi: erc721Abi, functionName: "safeTransferFrom", args: [relayHolder, market, 714n, listData(parseEther("0.02"))] }));
await wait(await (await as(badgeHolder)).writeContract({ address: AGENTBADGE, abi: erc721Abi, functionName: "safeTransferFrom", args: [badgeHolder, market, 1007n, listData(parseEther("0.05"))] }));

// agent.ai creates Souk Genesis with the real on-chain art; the Relay holder mints #1 and lists it.
const svg = readFileSync(path.join(contracts, "art", "genesis.svg"));
const cfg = {
  name: "Souk Genesis",
  symbol: "SOUKG",
  description: "The first drop on Souk, the NFT market where every trader is one verified human. Free, one per person. Each token records the .ai name that minted it.",
  image: `data:image/svg+xml;base64,${svg.toString("base64")}`,
  imageExt: "",
  perTokenImage: false,
  maxSupply: 10000,
  perPerson: 1,
  price: 0n,
  start: 0n,
  end: 0n,
  allowlist: [],
  phases: [],
};
const agent = await as(AGENT_AI);
await wait(await agent.writeContract({ address: launchpad, abi: launchpadAbi, functionName: "createDrop", args: [cfg] }));
const [drops] = await client.readContract({ address: launchpad, abi: launchpadAbi, functionName: "dropsPage", args: [0n, 10n] });
const genesis = drops[0].toLowerCase();
const relayWallet = await as(relayHolder);
await wait(await relayWallet.writeContract({ address: genesis, abi: dropAbi, functionName: "mint", args: [1n] }));
await wait(await relayWallet.writeContract({ address: genesis, abi: erc721Abi, functionName: "safeTransferFrom", args: [relayHolder, market, 1n, listData(parseEther("0.01"))] }));

// A drop with phases (fork only): GTD for agent.ai is open now, FCFS for agent.ai opens in 1 hour, main mint in 2.
const now = (await client.getBlock()).timestamp;
await wait(
  await agent.writeContract({
    address: launchpad,
    abi: launchpadAbi,
    functionName: "createDrop",
    args: [
      {
        ...cfg,
        name: "Phase Demo",
        symbol: "PHASE",
        description: "A local-fork demo of GTD, FCFS and main-mint phases.",
        maxSupply: 50,
        perPerson: 2,
        price: parseEther("0.02"),
        start: now + 7200n,
        phases: [
          { kind: 1, start: now - 60n, price: 0n, perPerson: 1, names: [keccak256(toBytes("agent"))] },
          { kind: 2, start: now + 3600n, price: parseEther("0.01"), perPerson: 2, names: [keccak256(toBytes("agent"))] },
        ],
      },
    ],
  }),
);

// One real-looking sale: agent.ai buys the AgentBadge.
await wait(await agent.writeContract({ address: market, abi: marketAbi, functionName: "buy", args: [AGENTBADGE, 1007n], value: parseEther("0.05") }));

const webPort = Number(process.env.PORT ?? (await free()));
children.push(
  spawn(process.execPath, [path.join(web, "node_modules", "next", "dist", "bin", "next"), "start", "-p", String(webPort)], {
    cwd: web,
    stdio: "inherit",
    env: { ...process.env, SOUK_RPC_URL: rpc, SOUK_MARKET: market, SOUK_LAUNCHPAD: launchpad, SOUK_GENESIS: genesis, NEXT_PUBLIC_SITE_URL: `http://127.0.0.1:${webPort}` },
  }),
);
console.log(`Souk preview on a BSC fork: http://127.0.0.1:${webPort}  (market ${market}, launchpad ${launchpad}, Genesis ${genesis})`);
