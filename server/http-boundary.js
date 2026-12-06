export function requestUrl(request, publicOrigin) {
  // Host is validated for HTTP syntax, never used as the trusted base.
  const authority = request.headers.host;
  if (typeof authority !== "string" || !/^[A-Za-z0-9.:\[\]-]+$/.test(authority)) throw new Error("Invalid authority");
  new URL("http://" + authority);
  if (typeof request.url !== "string" || !request.url.startsWith("/") || request.url.startsWith("//") ||
      /[\x00-\x20\x7f\\]/.test(request.url)) throw new Error("Invalid request target");
  const url = new URL(request.url,publicOrigin);
  if (url.origin !== new URL(publicOrigin).origin) throw new Error("Invalid origin");
  return url;
}
