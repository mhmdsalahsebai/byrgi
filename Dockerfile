# Control plane image. It also carries the agent binaries that new nodes
# download from /agent/v1/download/.
FROM golang:1.26-bookworm AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
ARG VERSION=dev
ENV CGO_ENABLED=0
RUN go build -trimpath -ldflags "-s -w -X main.version=${VERSION}" -o /out/byrgi-server ./cmd/server \
 && go build -trimpath -ldflags "-s -w -X main.version=${VERSION}" -o /out/byrgi ./cmd/byrgi \
 && GOARCH=amd64 go build -trimpath -ldflags "-s -w -X main.version=${VERSION}" -o /out/agents/byrgi-agent-linux-amd64 ./cmd/agent \
 && GOARCH=arm64 go build -trimpath -ldflags "-s -w -X main.version=${VERSION}" -o /out/agents/byrgi-agent-linux-arm64 ./cmd/agent \
 && mkdir -p /out/data

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /out/byrgi-server /out/byrgi /usr/local/bin/
COPY --from=build /out/agents/ /usr/local/share/byrgi/
# The image runs as nonroot (65532). /data must exist with that owner, or a new
# named volume mounted there is created root-owned and the server cannot write.
COPY --from=build --chown=65532:65532 /out/data /data
ENV BYRGI_DATA_DIR=/data BYRGI_AGENT_BIN_DIR=/usr/local/share/byrgi
VOLUME /data
EXPOSE 8080 8443
ENTRYPOINT ["/usr/local/bin/byrgi-server"]
