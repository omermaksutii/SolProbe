import type {
  CallRequest,
  CallResult,
  ChainAdapter,
  ChainProfile,
  SimulatedTransaction,
  TxResult,
} from "./types";
import {
  createPublicClient,
  createWalletClient,
  defineChain,
  http,
  isAddressEqual,
  keccak256,
  toHex,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";

function normalizeError(error: unknown): string {
  if (typeof error === "object" && error !== null) {
    const maybeShortMessage = (error as { shortMessage?: string }).shortMessage;
    if (maybeShortMessage) return maybeShortMessage;

    const maybeMessage = (error as { message?: string }).message;
    if (maybeMessage) return maybeMessage;
  }
  return "Unknown EVM adapter error";
}

export class EvmAdapter implements ChainAdapter {
  readonly profile: ChainProfile;
  private readonly client: ReturnType<typeof createPublicClient>;

  constructor(profile: ChainProfile) {
    if (profile.kind !== "evm") {
      throw new Error(`EvmAdapter received non-evm profile: ${profile.kind}`);
    }
    this.profile = profile;
    this.client = createPublicClient({
      transport: http(this.profile.rpcUrl),
    });
  }

  async call(input: CallRequest): Promise<CallResult> {
    try {
      const response = await this.client.call({
        to: input.to,
        data: input.data,
        account: input.from,
        value: input.value,
        blockNumber: input.blockNumber,
      });

      return {
        success: true,
        returnData: (response.data ?? "0x") as Hex,
      };
    } catch (error) {
      return {
        success: false,
        returnData: "0x",
        error: normalizeError(error),
      };
    }
  }

  async simulateTx(input: SimulatedTransaction): Promise<TxResult> {
    try {
      if (input.mode === "execute") {
        return await this.executeTx(input);
      }
      return await this.dryRunTx(input);
    } catch (error) {
      return {
        success: false,
        error: normalizeError(error),
      };
    }
  }

  async advanceTime(seconds: number): Promise<{ success: boolean; timestamp?: bigint; error?: string }> {
    if (!Number.isFinite(seconds) || seconds <= 0) {
      return {
        success: false,
        error: "advanceTime seconds must be greater than 0",
      };
    }

    try {
      await this.client.request({
        method: "evm_increaseTime",
        params: [Math.floor(seconds)],
      });
      await this.client.request({
        method: "evm_mine",
        params: [],
      });

      const latest = await this.client.getBlock({ blockTag: "latest" });
      return {
        success: true,
        timestamp: latest.timestamp,
      };
    } catch (error) {
      return {
        success: false,
        error: normalizeError(error),
      };
    }
  }

  private async dryRunTx(input: SimulatedTransaction): Promise<TxResult> {
    await this.client.call({
      to: input.to,
      data: input.data,
      account: input.from,
      value: input.value,
      blockNumber: input.blockNumber,
    });

    const gasUsed = await this.client.estimateGas({
      to: input.to,
      data: input.data,
      account: input.from,
      value: input.value,
      blockNumber: input.blockNumber,
    });

    const entropy = `${this.profile.id}:${input.from}:${input.to}:${input.data}:${String(
      input.value ?? 0n,
    )}:${Date.now()}`;
    const txHash = keccak256(toHex(entropy));

    return {
      success: true,
      txHash,
      gasUsed,
      executionMode: "simulate",
      receipt: {
        status: "success",
        gasUsed,
      },
    };
  }

  private async executeTx(input: SimulatedTransaction): Promise<TxResult> {
    const privateKey = process.env.SOLPROBE_PRIVATE_KEY as Hex | undefined;

    if (privateKey) {
      const account = privateKeyToAccount(privateKey);
      if (!isAddressEqual(account.address, input.from)) {
        return {
          success: false,
          executionMode: "execute",
          error: `SOLPROBE_PRIVATE_KEY address ${account.address} does not match tx sender ${input.from}`,
        };
      }

      const walletClient = createWalletClient({
        account,
        chain: this.getChainDefinition(),
        transport: http(this.profile.rpcUrl),
      });

      const txHash = await walletClient.sendTransaction({
        account,
        to: input.to,
        data: input.data,
        value: input.value,
      });

      const receipt = await this.client.waitForTransactionReceipt({ hash: txHash });
      return {
        success: receipt.status === "success",
        txHash,
        gasUsed: receipt.gasUsed,
        executionMode: "execute",
        receipt: {
          status: receipt.status,
          blockNumber: receipt.blockNumber,
          gasUsed: receipt.gasUsed,
        },
      };
    }

    const txHash = (await this.client.request({
      method: "eth_sendTransaction",
      params: [
        {
          from: input.from,
          to: input.to,
          data: input.data,
          value: input.value ? toHex(input.value) : undefined,
        },
      ],
    })) as `0x${string}`;

    const receipt = await this.client.waitForTransactionReceipt({ hash: txHash });
    return {
      success: receipt.status === "success",
      txHash,
      gasUsed: receipt.gasUsed,
      executionMode: "execute",
      receipt: {
        status: receipt.status,
        blockNumber: receipt.blockNumber,
        gasUsed: receipt.gasUsed,
      },
    };
  }

  private getChainDefinition() {
    return defineChain({
      id: this.profile.id,
      name: this.profile.name,
      nativeCurrency: {
        decimals: 18,
        name: "Native",
        symbol: "NATIVE",
      },
      rpcUrls: {
        default: {
          http: [this.profile.rpcUrl],
        },
      },
    });
  }
}
