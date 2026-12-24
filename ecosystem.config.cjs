module.exports = {
  apps: [
    {
      name: "dat-com",
      cwd: __dirname,
      script: ".next/standalone/server.js",
      instances: 1,
      exec_mode: "fork",
      autorestart: true,
      watch: false,
      max_memory_restart: "512M",
      env: {
        NODE_ENV: "production",
        PORT: "3020",
        HOSTNAME: "0.0.0.0",
        COMTRUA_DATA_DIR: require("node:path").resolve(
          __dirname,
          "..",
          "Dat-Com-data",
        ),
        ...(process.env.COMTRUA_AUDIT_PASSWORD
          ? { COMTRUA_AUDIT_PASSWORD: process.env.COMTRUA_AUDIT_PASSWORD }
          : {}),
        ...(process.env.TRUST_PROXY
          ? { TRUST_PROXY: process.env.TRUST_PROXY }
          : {}),
      },
    },
  ],
};
