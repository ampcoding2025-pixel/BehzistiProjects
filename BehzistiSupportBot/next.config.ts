import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  serverExternalPackages: [
    "@microsoft/copilot-sdk",
    "koffi",
    "pdf-parse",
    "pdfjs-dist",
    "mammoth",
    "tesseract.js",
    "xlsx",
  ],
};

export default nextConfig;
