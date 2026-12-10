import type { NextConfig } from 'next';
const config: NextConfig = {
  // PDF export is a Node route handler, so this app cannot be a static export.
  poweredByHeader: false,
  serverExternalPackages: ['@playwright/test'],
  allowedDevOrigins: ['lokr.43.157.228.25.sslip.io'],
};
export default config;
