import { apiRequest } from "../lib/queryClient";

export interface ApiKey {
  id: string;
  provider: string;
  keyHint: string;
  isActive: boolean;
  createdAt: string;
}

export interface Provider {
  id: string;
  name: string;
  models: string[];
}

/**
 * Single trust boundary for the AI wire contract: the server owns the shape,
 * and the interface at each call site declares what we expect back.
 */
async function readJson<T>(res: Response): Promise<T> {
  return (await res.json()) as T;
}

/**
 * AI Service - Frontend client for BYOK AI API
 * Handles API key management and chat requests
 */
export const aiService = {
  /**
   * Get list of supported AI providers
   */
  async getProviders(): Promise<Provider[]> {
    const res = await apiRequest("GET", "/api/v1/ai/providers");
    return readJson<Provider[]>(res);
  },

  /**
   * Get user's stored API keys (returns hints only)
   */
  async getApiKeys(): Promise<ApiKey[]> {
    const res = await apiRequest("GET", "/api/v1/ai/keys");
    return readJson<ApiKey[]>(res);
  },

  /**
   * Save a new API key (encrypted server-side)
   */
  async saveApiKey(provider: string, apiKey: string): Promise<ApiKey> {
    const res = await apiRequest("POST", "/api/v1/ai/keys", {
      provider,
      apiKey,
    });
    return readJson<ApiKey>(res);
  },

  /**
   * Delete an API key
   */
  async deleteApiKey(keyId: string): Promise<void> {
    await apiRequest("DELETE", `/api/v1/ai/keys/${keyId}`);
  },

  /**
   * Test an API key without storing it
   */
  async testApiKey(
    provider: string,
    apiKey: string,
  ): Promise<{ valid: boolean; message?: string }> {
    const res = await apiRequest("POST", "/api/v1/ai/keys/test", {
      provider,
      apiKey,
    });
    return readJson<{ valid: boolean; message?: string }>(res);
  },
};
