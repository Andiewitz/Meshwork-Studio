#!/usr/bin/env bash
set -euo pipefail
probe() {
  curl --fail --silent --show-error --max-time 3 "$1" |
    node -e 'let data="";process.stdin.on("data",chunk=>data+=chunk).on("end",()=>{
      try {
        const response=JSON.parse(data)
        if(process.argv[1]==="providers"?typeof response.cognito!=="boolean":response.status!=="ready")process.exitCode=1
      } catch {process.exitCode=1}
    })' "$2"
}
for ((attempt=1; attempt<=${RELEASE_ATTEMPTS:-12}; attempt++)); do
  if probe http://127.0.0.1:5000/ready node &&
     probe http://127.0.0.1:8081/readyz auth &&
     probe http://127.0.0.1/api/v1/auth/providers providers; then
    echo "Node, identity and ingress are ready"
    exit 0
  fi
  sleep 1
done
echo "Deployment failed readiness checks" >&2
exit 1
