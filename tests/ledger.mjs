import { encodeAbiParameters, padHex, toEventSelector, toHex } from "viem";

// The isolated chain supplies raw receipt logs separately from the decoded
// getLogs results. The production readers still have to verify both.
export function ledger(token, state) {
  const id = (number) => toHex(number, { size: 32 });
  function balance(owner, height = state.head) {
    let value = BigInt(state.initial[owner] ?? 0);
    for (const row of state.rows) {
      if (row.height > height) continue;
      if (row.from === owner) value -= BigInt(row.units);
      if (row.to === owner) value += BigInt(row.units);
    }
    return value;
  }
  const raw = ({ tx, height, index = 0, units, from, to }) => ({
    transactionHash: id(tx), blockNumber: BigInt(height), blockHash: id(height), logIndex: index, address: token,
    data: encodeAbiParameters([{ type: "uint256" }], [BigInt(units)]),
    topics: [toEventSelector("Transfer(address,address,uint256)"), padHex(from), padHex(to)],
  });
  return {
    balance,
    getChainId: async () => state.chainId ?? 10143,
    getBlockNumber: async () => { state.watching = true; return BigInt(state.head); },
    getBlock: async ({ blockNumber = BigInt(state.head) }) => ({
      number: blockNumber, hash: id(blockNumber), timestamp: 1700000000n + blockNumber,
    }),
    getLogs: async ({ address, args, fromBlock, toBlock }) => {
      state.windows = (state.windows ?? 0) + 1;
      if (state.offline || address !== token || toBlock - fromBlock >= 100n) throw Error("Provider unavailable");
      if (state.defer) await new Promise((resolve) => (state.waiting ??= []).push(resolve));
      return state.rows.filter(({ from, to, height }) => height >= fromBlock && height <= toBlock &&
        (args.to === to || args.from === from)).map((row) => ({
          ...raw(row), args: { from: row.from, to: row.to, value: BigInt(row.units) },
        }));
    },
    getTransactionReceipt: async ({ hash }) => {
      state.receipts = (state.receipts ?? 0) + 1;
      const logs = state.rows.filter(({ tx }) => id(tx) === hash).map(raw);
      const { blockNumber, blockHash } = logs[0];
      return { status: "success", transactionHash: hash, blockNumber, blockHash, logs };
    },
    readContract: async ({ args, blockNumber }) => {
      state.probes = (state.probes ?? 0) + 1;
      return balance(args[0], blockNumber);
    },
  };
}
