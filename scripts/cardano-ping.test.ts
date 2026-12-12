import { describe, expect, it } from "vitest";
import {
  assertPreprod,
  blockFromKoiosTip,
  cardanoSettings,
  formatAda,
  formatPingReport,
  isPositiveLovelace,
  parseMnemonic,
  pickSetting,
  safeError,
  selectProvider,
} from "./cardano-ping";

describe("M081 cardano ping", () => {
  it("prefers process env, then the first non-empty file", () => {
    expect(pickSetting("from-process", ["from-file"])).toBe("from-process");
    expect(pickSetting("  ", ["server-value", "root-value"])).toBe(
      "server-value",
    );
    expect(pickSetting(undefined, ["", "root-value"])).toBe("root-value");
    expect(pickSetting(undefined, [undefined])).toBeUndefined();
  });

  it("reads chain settings without keeping blank file values", () => {
    const settings = cardanoSettings({ SPONSOR_MNEMONIC: "from process" }, [
      { BLOCKFROST_KEY: "preprod-key", SPONSOR_MNEMONIC: "" },
      {},
    ]);
    expect(settings.SPONSOR_MNEMONIC).toBe("from process");
    expect(settings.BLOCKFROST_KEY).toBe("preprod-key");
    expect(settings.CARDANO_PROVIDER).toBeUndefined();
  });

  it("defaults to Koios unless a Blockfrost credential is present", () => {
    const empty = cardanoSettings({}, []);
    expect(selectProvider(empty)).toBe("koios");
    expect(selectProvider({ ...empty, CARDANO_PROVIDER: "blockfrost" })).toBe(
      "blockfrost",
    );
    expect(
      selectProvider({
        ...empty,
        BLOCKFROST_URL: "https://example.test/api/v0",
      }),
    ).toBe("blockfrost");
    expect(() =>
      selectProvider({ ...empty, CARDANO_PROVIDER: "mainnet" }),
    ).toThrow(/blockfrost or koios/);
  });

  it("refuses any network other than preprod", () => {
    expect(assertPreprod(undefined)).toBe("preprod");
    expect(() => assertPreprod("mainnet")).toThrow(/preprod/);
  });

  it("accepts BIP39 lengths and never echoes the words in the error", () => {
    expect(
      parseMnemonic(
        "one two three four five six seven eight nine ten eleven twelve",
      ),
    ).toHaveLength(12);
    expect(() => parseMnemonic("only three words")).toThrow(/got 3/);
    expect(() => parseMnemonic("only three words")).not.toThrow(/only three/);
  });

  it("formats lovelace without floating point and detects a positive balance", () => {
    expect(formatAda("0")).toBe("0.000000");
    expect(formatAda("10000000")).toBe("10.000000");
    expect(formatAda("10000000000000")).toBe("10000000.000000");
    expect(isPositiveLovelace("0")).toBe(false);
    expect(isPositiveLovelace("1")).toBe(true);
    expect(isPositiveLovelace("-1")).toBe(false);
  });

  it("maps a Koios tip row onto the printed block", () => {
    const block = blockFromKoiosTip([
      {
        hash: "abc",
        epoch_no: 330,
        abs_slot: 141068618,
        block_no: 5505786,
      },
    ]);
    expect(block).toEqual({
      hash: "abc",
      slot: "141068618",
      epoch: 330,
      height: 5505786,
    });
  });

  it("prints the address and balance, not a mnemonic", () => {
    const report = formatPingReport({
      network: "preprod",
      provider: "koios",
      block: { hash: "abc", slot: "1", epoch: 2, height: 3 },
      sponsor: "addr_test1qqexample",
      lovelace: "10000000000",
    });
    expect(report).toContain("sponsor: addr_test1qqexample");
    expect(report).toContain("balance: 10000.000000 ADA");
    expect(report).not.toContain("solution");
  });

  it("redacts bearer tokens from provider errors", () => {
    expect(safeError(new Error("unauthorized Bearer secret-token"))).toBe(
      "unauthorized Bearer [redacted]",
    );
  });
});
