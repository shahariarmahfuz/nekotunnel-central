use std::path::Path;

pub fn write_slot_files(slot_dir: &Path, frp_token: &str, frp_version: &str) -> Result<(), String> {
    std::fs::create_dir_all(slot_dir)
        .map_err(|e| format!("failed to create slot dir: {e}"))?;

    let dockerfile = format!(
        r#"FROM alpine:latest

RUN apk add --no-cache sslh wget tar ca-certificates

ENV FRP_VERSION={frp_version}

RUN ARCH=$(uname -m) && \
    if [ "$ARCH" = "aarch64" ]; then FRP_ARCH="arm64"; else FRP_ARCH="amd64"; fi && \
    wget -q "https://github.com/fatedier/frp/releases/download/v${{FRP_VERSION}}/frp_${{FRP_VERSION}}_linux_${{FRP_ARCH}}.tar.gz" && \
    tar xzf "frp_${{FRP_VERSION}}_linux_${{FRP_ARCH}}.tar.gz" && \
    mv "frp_${{FRP_VERSION}}_linux_${{FRP_ARCH}}" /frp && \
    rm "frp_${{FRP_VERSION}}_linux_${{FRP_ARCH}}.tar.gz"

COPY frps.toml /frp/frps.toml
COPY start.sh /start.sh

RUN chmod +x /start.sh

CMD ["/start.sh"]
"#
    );

    let frps_toml = format!(
        r#"bindAddr = "127.0.0.1"
bindPort = 7000

proxyBindAddr = "127.0.0.1"

auth.method = "token"
auth.token = "{frp_token}"

[transport]
heartbeatTimeout = 90
tcpMux = true
tcpMuxKeepaliveInterval = 30
tcpKeepalive = 7200
tls.force = true

[[allowPorts]]
single = 6000
"#
    );

    let start_sh = r#"#!/bin/sh
set -eu

SSLH_PID=""
FRPS_PID=""

cleanup() {
    kill -TERM "$SSLH_PID" "$FRPS_PID" 2>/dev/null || true
    wait "$SSLH_PID" 2>/dev/null || true
    wait "$FRPS_PID" 2>/dev/null || true
}

term() {
    cleanup
    exit 0
}

trap term INT TERM
trap cleanup EXIT

/frp/frps -c /frp/frps.toml &
FRPS_PID=$!
sleep 1

if command -v sslh-select >/dev/null 2>&1; then
    SSLH_BIN="sslh-select"
else
    SSLH_BIN="sslh"
fi

if "$SSLH_BIN" -h 2>&1 | grep -q -- '--tls'; then
    TLS_OPT="--tls"
else
    TLS_OPT="--ssl"
fi

start_sslh() {
    "$SSLH_BIN" -f -u root \
      -p "0.0.0.0:${PORT:-8080}" \
      --ssh "127.0.0.1:6000" \
      "$TLS_OPT" "127.0.0.1:7000" \
      --on-timeout ssh \
      --timeout 2 &
    SSLH_PID=$!
}

start_sslh

while kill -0 "$FRPS_PID" 2>/dev/null; do
    if ! kill -0 "$SSLH_PID" 2>/dev/null; then
        echo "[slot] sslh exited, restarting..." >&2
        sleep 1
        start_sslh
    fi
    sleep 2
done

exit 1
"#;

    std::fs::write(slot_dir.join("Dockerfile"), dockerfile)
        .map_err(|e| format!("failed to write Dockerfile: {e}"))?;
    std::fs::write(slot_dir.join("frps.toml"), frps_toml)
        .map_err(|e| format!("failed to write frps.toml: {e}"))?;
    std::fs::write(slot_dir.join("start.sh"), start_sh)
        .map_err(|e| format!("failed to write start.sh: {e}"))?;
    std::fs::write(slot_dir.join(".railwayignore"), ".git\nnode_modules\n*.log\n")
        .map_err(|e| format!("failed to write .railwayignore: {e}"))?;

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(
            slot_dir.join("start.sh"),
            std::fs::Permissions::from_mode(0o755),
        )
        .map_err(|e| format!("failed to chmod start.sh: {e}"))?;
    }

    Ok(())
}

