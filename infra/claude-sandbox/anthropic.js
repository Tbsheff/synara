export function anthropicRequest(request, env) {
  const url = new URL(request.url);
  if (
    url.origin !== "https://api.anthropic.com" ||
    request.method !== "POST" ||
    !["/v1/messages", "/v1/messages/count_tokens"].includes(url.pathname) ||
    !env.ANTHROPIC_API_KEY
  )
    return new Response(null, { status: 403 });
  const headers = new Headers(request.headers);
  headers.delete("authorization");
  headers.delete("host");
  headers.set("x-api-key", env.ANTHROPIC_API_KEY);
  return fetch(request, { headers, redirect: "manual" });
}
