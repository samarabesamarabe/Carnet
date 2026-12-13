/** @type {import('next').NextConfig} */
const nextConfig = {
  async rewrites() {
    // L'application est une page autonome (public/app.html) servie à l'adresse principale.
    return { beforeFiles: [
      { source: "/", destination: "/app.html" },
      // Une seule route d'API (app/api/r) sans dossier « [...path] », que l'envoi par le site GitHub refuse.
      { source: "/api/:path*", destination: "/api/r" },
    ] };
  },
  async headers() {
    return [{ source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache" }, { key: "Service-Worker-Allowed", value: "/" }] }];
  },
};
export default nextConfig;
