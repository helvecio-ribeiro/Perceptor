const fs = require('fs');
const os = require('os');
const dns = require('dns').promises;
const net = require('net');
const https = require('https');

const DEFAULT_TIMEOUT_SECONDS = 30;
const MAX_REQUEST_LOG_BYTES = 1024;
const MAX_RESPONSE_BYTES = 10 * 1024 * 1024;
const REDACTED_HEADER_PATTERN = /^(authorization|proxy-authorization|cookie|set-cookie|x-api-key|api-key|x-auth-token)$/i;

function redactHeaders(headers) {
  return Object.entries(headers || {}).reduce((acc, [key, value]) => {
    acc[key] = REDACTED_HEADER_PATTERN.test(String(key || '').trim()) ? '[REDACTED]' : String(value ?? '');
    return acc;
  }, {});
}

function formatBodyPreview(body) {
  if (body == null || body === '') return '';
  const text = typeof body === 'string' ? body : JSON.stringify(body, null, 2);
  const normalized = String(text);
  return normalized.length > MAX_REQUEST_LOG_BYTES
    ? `${normalized.slice(0, MAX_REQUEST_LOG_BYTES)}\n... [truncated]`
    : normalized;
}

function normalizeHeaders(headers) {
  if (!headers || typeof headers !== 'object' || Array.isArray(headers)) {
    return {};
  }
  return Object.entries(headers).reduce((acc, [key, value]) => {
    const normalizedKey = String(key || '').trim();
    if (!normalizedKey) return acc;
    acc[normalizedKey] = value == null ? '' : String(value);
    return acc;
  }, {});
}

function buildRequestBody(parsed) {
  if (!Object.prototype.hasOwnProperty.call(parsed, 'body')) {
    return { body: undefined, serializedBody: '' };
  }

  const bodyValue = parsed.body;
  if (bodyValue == null) {
    return { body: undefined, serializedBody: '' };
  }

  if (typeof bodyValue === 'string') {
    return { body: bodyValue, serializedBody: bodyValue };
  }

  if (typeof bodyValue === 'object') {
    const serialized = JSON.stringify(bodyValue);
    return { body: serialized, serializedBody: JSON.stringify(bodyValue, null, 2) };
  }

  return { body: String(bodyValue), serializedBody: String(bodyValue) };
}

function getBlockedServerAddresses() {
  const blocked = new Set(['127.0.0.1', '0.0.0.0', '::1']);
  const interfaces = os.networkInterfaces();
  Object.values(interfaces).forEach((entries) => {
    (entries || []).forEach((entry) => {
      const address = String(entry?.address || '').trim();
      if (address) {
        blocked.add(address);
      }
    });
  });
  return blocked;
}

async function assertUrlAllowed(rawUrl) {
  let parsedUrl;
  try {
    parsedUrl = new URL(String(rawUrl || '').trim());
  } catch (error) {
    throw new Error(`Invalid URL: ${error.message}`);
  }

  if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
    throw new Error('HTTP Request only supports http and https URLs');
  }

  const hostname = String(parsedUrl.hostname || '').trim().toLowerCase();
  const blockedAddresses = getBlockedServerAddresses();
  if (hostname === 'localhost' || blockedAddresses.has(hostname)) {
    throw new Error(`Target host is not allowed: ${hostname}`);
  }

  if (!net.isIP(hostname)) {
    try {
      const resolved = await dns.lookup(hostname, { all: true, verbatim: true });
      for (const entry of resolved) {
        const address = String(entry?.address || '').trim();
        if (address && blockedAddresses.has(address)) {
          throw new Error(`Target host resolves to a blocked server address: ${address}`);
        }
      }
    } catch (error) {
      if (String(error.message || '').includes('blocked server address')) {
        throw error;
      }
      // Leave normal DNS failures to fetch.
    }
  }
}

async function readResponseTextWithCap(response) {
  if (!response.body || typeof response.body.getReader !== 'function') {
    const text = await response.text();
    if (Buffer.byteLength(text, 'utf8') > MAX_RESPONSE_BYTES) {
      throw new Error(`HTTP response exceeded ${MAX_RESPONSE_BYTES} bytes`);
    }
    return text;
  }

  const reader = response.body.getReader();
  const chunks = [];
  let totalBytes = 0;
  const decoder = new TextDecoder();
  let text = '';

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = Buffer.from(value);
      totalBytes += chunk.length;
      if (totalBytes > MAX_RESPONSE_BYTES) {
        await reader.cancel('response too large');
        throw new Error(`HTTP response exceeded ${MAX_RESPONSE_BYTES} bytes`);
      }
      chunks.push(chunk);
    }
    for (const chunk of chunks) {
      text += decoder.decode(chunk, { stream: true });
    }
    text += decoder.decode();
    return text;
  } finally {
    reader.releaseLock();
  }
}

function readNodeStreamWithCap(stream) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;

    stream.on('data', (chunk) => {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      totalBytes += buffer.length;
      if (totalBytes > MAX_RESPONSE_BYTES) {
        stream.destroy(new Error(`HTTP response exceeded ${MAX_RESPONSE_BYTES} bytes`));
        return;
      }
      chunks.push(buffer);
    });

    stream.on('end', () => {
      resolve(Buffer.concat(chunks).toString('utf8'));
    });

    stream.on('error', (error) => {
      reject(error);
    });
  });
}

function executeTrustedTlsRequest({ url, method, headers, body, timeoutMs }) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const parsedUrl = new URL(url);
    const request = https.request(
      parsedUrl,
      {
        method,
        headers,
        rejectUnauthorized: false,
      },
      async (response) => {
        try {
          const bodyText = await readNodeStreamWithCap(response);
          if (settled) return;
          settled = true;
          resolve({
            ok: response.statusCode >= 200 && response.statusCode < 300,
            status: response.statusCode || 0,
            statusText: response.statusMessage || '',
            headers: response.headers,
            bodyText,
          });
        } catch (error) {
          if (settled) return;
          settled = true;
          reject(error);
        }
      }
    );

    request.setTimeout(timeoutMs, () => {
      request.destroy(new Error(`Request timed out after ${timeoutMs} ms`));
    });

    request.on('error', (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    });

    if (body != null && body !== '') {
      request.write(body);
    }
    request.end();
  });
}

async function executeHttpRequest(config) {
  const {
    method = 'GET',
    url,
    headers = {},
    body,
    timeoutSeconds = DEFAULT_TIMEOUT_SECONDS,
    responseFormat = 'text',
    failOnNon2xx = true,
    trustCaCertificate = false,
  } = config || {};

  const normalizedMethod = String(method || 'GET').trim().toUpperCase();
  const normalizedUrl = String(url || '').trim();
  if (!normalizedUrl) {
    throw new Error('HTTP Request requires a URL');
  }
  await assertUrlAllowed(normalizedUrl);

  const normalizedHeaders = normalizeHeaders(headers);
  const { body: requestBody, serializedBody } = buildRequestBody({ body });
  if (requestBody != null && typeof body === 'object' && body !== null && !Array.isArray(body)) {
    const hasContentType = Object.keys(normalizedHeaders).some((key) => key.toLowerCase() === 'content-type');
    if (!hasContentType) {
      normalizedHeaders['Content-Type'] = 'application/json';
    }
  }

  const timeoutMs = Math.max(1, Number(timeoutSeconds || DEFAULT_TIMEOUT_SECONDS)) * 1000;
  const controller = new AbortController();
  const timeoutHandle = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const startedAt = Date.now();
    let response;
    try {
      if (normalizedUrl.startsWith('https://') && trustCaCertificate) {
        response = await executeTrustedTlsRequest({
          url: normalizedUrl,
          method: normalizedMethod,
          headers: normalizedHeaders,
          body: requestBody,
          timeoutMs,
        });
      } else {
        response = await fetch(normalizedUrl, {
          method: normalizedMethod,
          headers: normalizedHeaders,
          body: requestBody,
          signal: controller.signal,
        });
      }
    } catch (error) {
      const causeDetail = error?.cause?.code || error?.cause?.message || '';
      const directDetail = error?.code || error?.message || '';
      const detail = causeDetail || directDetail;
      const detailText = detail ? ` (${detail})` : '';
      throw new Error(`fetch failed${detailText}`);
    }
    const elapsedMs = Date.now() - startedAt;
    const responseText = typeof response.bodyText === 'string'
      ? response.bodyText
      : await readResponseTextWithCap(response);
    let formattedResponse = responseText;

    if (String(responseFormat || 'text').toLowerCase() === 'json' && responseText.trim()) {
      try {
        formattedResponse = JSON.stringify(JSON.parse(responseText), null, 2);
      } catch (_) {
        // Keep the raw body when the response is not valid JSON.
      }
    }

    return {
      success: !failOnNon2xx || response.ok,
      request: {
        method: normalizedMethod,
        url: normalizedUrl,
        headers: normalizedHeaders,
        redactedHeaders: redactHeaders(normalizedHeaders),
        bodyPreview: formatBodyPreview(serializedBody),
      },
      response: {
        ok: response.ok,
        status: response.status,
        statusText: response.statusText,
        headers: typeof response.headers?.entries === 'function'
          ? Object.fromEntries(response.headers.entries())
          : Object.fromEntries(Object.entries(response.headers || {}).map(([key, value]) => [key, Array.isArray(value) ? value.join(', ') : String(value ?? '')])),
        bodyText: responseText,
        formattedBody: formattedResponse,
        elapsedMs,
      },
    };
  } finally {
    clearTimeout(timeoutHandle);
  }
}

function writeHttpResponseToFile(filePath, content) {
  fs.writeFileSync(filePath, String(content ?? ''), 'utf8');
}

module.exports = {
  DEFAULT_TIMEOUT_SECONDS,
  MAX_REQUEST_LOG_BYTES,
  MAX_RESPONSE_BYTES,
  executeHttpRequest,
  writeHttpResponseToFile,
};
