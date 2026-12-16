import type { NextConfig } from "next";

const PROTO = ["./proto/**/*.proto"];

const nextConfig: NextConfig = {
  // Os .proto do Riva (gRPC da NVIDIA) são lidos em tempo de execução: precisam ir junto para as funções da Vercel.
  outputFileTracingIncludes: {
    "/api/turno": PROTO,
    "/api/vozes": PROTO,
    "/api/voz-teste": PROTO,
  },
  serverExternalPackages: ["@grpc/grpc-js", "@grpc/proto-loader"],
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "Permissions-Policy", value: "microphone=(self), camera=(), geolocation=()" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      },
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache" }] },
    ];
  },
};

export default nextConfig;
