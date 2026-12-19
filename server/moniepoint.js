const API_BASE = "https://api.pos.moniepoint.com";

function configuration(env = process.env) {
  const apiKey = String(env.MONIEPOINT_API_KEY || "").trim();
  const expectedEnvironment = String(env.MONIEPOINT_ENVIRONMENT || "SANDBOX").trim().toUpperCase();
  const businessId = String(env.MONIEPOINT_BUSINESS_ID || "").trim();
  const terminalSerial = String(env.MONIEPOINT_TERMINAL_SERIAL || "").trim();
  return {
    configured: !!apiKey && ["SANDBOX","PRODUCTION"].includes(expectedEnvironment),
    apiKey,
    expectedEnvironment,
    businessId,
    terminalSerial
  };
}

function createMoniepointClient({ env = process.env, fetchImpl = globalThis.fetch, timeoutMs = 12000 } = {}) {
  const config = configuration(env);
  if (typeof fetchImpl !== "function") throw new Error("This Node.js runtime does not provide fetch().");
  async function request(path) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(API_BASE + path, {
        method: "GET",
        headers: { Authorization: "Bearer " + config.apiKey, Accept: "application/json" },
        signal: controller.signal
      });
      const raw = await response.text();
      let data = null;
      try { data = raw ? JSON.parse(raw) : null; } catch { throw new Error("Moniepoint returned a non-JSON response."); }
      if (!response.ok) {
        const error = new Error("Moniepoint API request failed with HTTP " + response.status + ".");
        error.status = response.status;
        throw error;
      }
      return data;
    } finally {
      clearTimeout(timer);
    }
  }
  async function introspect() {
    if (!config.configured) throw new Error("Moniepoint sandbox credentials and a valid environment setting are not configured.");
    const result = await request("/v1/introspect");
    const scopes = Array.isArray(result?.scopes) ? result.scopes : [];
    const businesses = Array.isArray(result?.businesses) ? result.businesses : [];
    if (result?.authMethod !== "API_KEY") throw new Error("Moniepoint credential is not an API key.");
    if (String(result?.environment || "").toUpperCase() !== config.expectedEnvironment) {
      throw new Error("Moniepoint credential environment does not match MONIEPOINT_ENVIRONMENT.");
    }
    if (config.businessId && !businesses.some(x => String(x.id) === config.businessId)) {
      throw new Error("Configured Moniepoint business ID is not authorised by this API key.");
    }
    return {
      ok: true,
      environment: result.environment,
      auth_method: result.authMethod,
      scopes,
      businesses: businesses.map(x => ({ id: x.id, name: x.businessName || null })),
      transaction_read: scopes.includes("transaction:read"),
      transaction_push: scopes.includes("transaction:push"),
      webhook_read: scopes.includes("webhook:read"),
      webhook_write: scopes.includes("webhook:write"),
      business_configured: !!config.businessId,
      terminal_configured: !!config.terminalSerial
    };
  }
  async function getTransaction(merchantReference) {
    const reference = String(merchantReference || "").trim();
    if (!reference || reference.length > 120 || /[\u0000-\u001f]/.test(reference)) {
      throw new Error("A valid Moniepoint merchant reference is required.");
    }
    const auth = await introspect();
    if (!auth.transaction_read) throw new Error("The Moniepoint API key does not have transaction:read scope.");
    return request("/v1/transactions/merchants/" + encodeURIComponent(reference));
  }
  return { config: { configured: config.configured, environment: config.expectedEnvironment, businessConfigured: !!config.businessId, terminalConfigured: !!config.terminalSerial }, introspect, getTransaction };
}

function registerMoniepointRoutes(app, { requireAuth, requireOwner, client = createMoniepointClient() }) {
  app.get("/api/moniepoint/status", requireAuth, requireOwner, async (req,res) => {
    if (!client.config.configured) return res.json({
      configured: false,
      environment: client.config.environment,
      business_configured: client.config.businessConfigured,
      terminal_configured: client.config.terminalConfigured,
      api_connected: false,
      message: "Configure Moniepoint credentials locally on the host to test the connection."
    });
    try {
      const result = await client.introspect();
      res.json({ configured: true, api_connected: true, ...result });
    } catch (error) {
      res.status(502).json({ configured: true, api_connected: false, error: error.message });
    }
  });
  app.get("/api/moniepoint/transactions/:merchantReference", requireAuth, requireOwner, async (req,res) => {
    try {
      const result = await client.getTransaction(req.params.merchantReference);
      res.json({ verified_by_provider: true, transaction: result });
    } catch (error) {
      res.status(error.status || 502).json({ verified_by_provider: false, error: error.message });
    }
  });
}

module.exports = { API_BASE, configuration, createMoniepointClient, registerMoniepointRoutes };
