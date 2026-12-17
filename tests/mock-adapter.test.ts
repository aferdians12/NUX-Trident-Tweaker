import { describe, it, expect, vi } from "vitest";
import { MockDeviceAdapter } from "@device/index";

describe("MockDeviceAdapter", () => {
  it("enforces connect/disconnect lifecycle and emits connectionChanged", async () => {
    const adapter = new MockDeviceAdapter({ latencyMs: 5 });
    const onConn = vi.fn();
    adapter.on("connectionChanged", onConn);

    expect(adapter.isConnected()).toBe(false);
    await expect(adapter.listPresets()).rejects.toThrow(/not connected/);

    await adapter.connect();
    expect(adapter.isConnected()).toBe(true);
    expect(onConn).toHaveBeenCalledWith(
      expect.objectContaining({ connected: true, mode: "mock" })
    );

    const list = await adapter.listPresets();
    expect(list).toHaveLength(96);

    await adapter.disconnect();
    expect(adapter.isConnected()).toBe(false);
  });

  it("clamps/rounds parameters and rejects invalid parameter keys/types", async () => {
    const adapter = new MockDeviceAdapter({ latencyMs: 2 });
    await adapter.connect();
    await adapter.selectPreset(2); // 01C: SLO 100 Lead

    const onParam = vi.fn();
    adapter.on("parameterChanged", onParam);

    const clamped = await adapter.setParameter("AMP", "knob1", 142.7);
    expect(clamped).toBe(100);
    expect(onParam).toHaveBeenCalledWith(
      expect.objectContaining({ blockId: "AMP", paramKey: "knob1", value: 100 })
    );

    await expect(adapter.setParameter("AMP", "knob1", Number.NaN)).rejects.toThrow();
    await expect(adapter.setParameter("AMP", "badKey", 50)).rejects.toThrow(/Unknown parameter/);
  });

  it("ALWAYS backs up the previous preset before writing to a slot", async () => {
    const adapter = new MockDeviceAdapter({ latencyMs: 2 });
    await adapter.connect();

    const original = await adapter.readPreset(0);
    const onBackup = vi.fn();
    adapter.on("backupCreated", onBackup);

    const modified = { ...original, name: "Updated Twin" };
    const backup = await adapter.writePreset(0, modified);

    expect(backup.slot).toBe(0);
    expect(backup.preset.name).toBe(original.name);
    expect(onBackup).toHaveBeenCalledTimes(1);
    expect(adapter.getBackups()).toHaveLength(1);

    const after = await adapter.readPreset(0);
    expect(after.name).toBe("Updated Twin");
  });
});
