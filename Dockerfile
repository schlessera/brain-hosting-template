FROM oven/bun:1.4.2@sha256:9114c058aeae42162ee16dd5084b95fe9473970bb6bcb5b232ab1630f0546895 AS base
WORKDIR /opt/host

FROM base AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends \
    bubblewrap util-linux coreutils git ca-certificates iproute2 btrfs-progs python3 \
    imagemagick-7.q16=8:7.1.1.43+dfsg1-1+deb13u15 poppler-utils=25.03.0-5+deb13u4 \
    chromium=156.0.8078.159-1~deb13u1 chromium-common=156.0.8078.159-1~deb13u1 \
    chromium-sandbox=156.0.8078.159-1~deb13u1 fontconfig \
    fonts-noto-core fonts-noto-color-emoji fonts-dejavu-core fonts-liberation \
    && fc-cache -f && rm -rf /var/lib/apt/lists/* \
    && groupadd -g 10001 brain && useradd -u 10001 -g brain -d /state/home brain \
    && install -d -o brain -g brain -m 0700 /state /state/home
ENV PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium

FROM base AS build
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --ignore-scripts
COPY tsconfig.json index.html ./
COPY bin/server.ts bin/boot-report.ts bin/
COPY config/host-requirements.ts config/renderer-packs.ts config/
COPY src/ src/
COPY public/ public/
COPY scripts/ scripts/
COPY branding/ branding/
RUN bun run typecheck && bun run build

FROM runtime AS host
COPY package.json bun.lock ./
RUN bun install --production --frozen-lockfile --ignore-scripts \
    && chmod -R go-w /opt/host && rm -rf /root/.bun/install/cache
COPY --from=build /opt/host/dist/ dist/
COPY --from=build /opt/host/config/ config/
COPY --from=build /opt/host/bin/ bin/
COPY config/image-policy.xml /etc/ImageMagick-7/policy.xml
COPY --chmod=0555 bin/entrypoint.sh bin/
# COPY preserves a private checkout's 0600 files. The app must be able to
# read the immutable host entries without gaining write access to them.
RUN chmod -R a+rX,go-w bin config dist package.json bun.lock /etc/ImageMagick-7/policy.xml
ENV NODE_ENV=production HOME=/state/home HOST=0.0.0.0 PORT=3000 \
    BRAIN_PATH=/store/brain DB_PATH=/state/brain-ui.db \
    BRAIN_UI_NATIVE_BRAIN_SOCKET=/run/brain-native/store.sock
# Local Docker and Compose builds have no Git metadata. Fingerprint only the
# allowlisted source context, before a CI revision can invalidate this layer.
RUN --mount=type=bind,target=/source /bin/bash -euo pipefail -c 'cd /source && \
    find . -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum | \
    sha256sum | cut -d " " -f 1 > /opt/host/source-revision'
ARG BRAIN_UI_BUILD_REVISION
ENV BRAIN_UI_BUILD_REVISION=${BRAIN_UI_BUILD_REVISION}
USER 10001:10001
ENTRYPOINT ["/opt/host/bin/entrypoint.sh"]
CMD ["bun", "--no-env-file", "bin/server.ts"]

FROM base AS helper-build
RUN apt-get update && apt-get install -y --no-install-recommends gcc libc6-dev
COPY identity/entry.c ./
RUN gcc -O2 -Wall -Wextra -Werror -D_FORTIFY_SOURCE=3 -fstack-protector-strong \
    -fPIE -pie -Wl,-z,relro,-z,now -o /identity entry.c

# Explicit qualification target. The original host never installs a setuid file.
FROM host AS worker-identity
USER 0:0
RUN groupadd -g 10002 agent && useradd -u 10002 -g agent -G brain -M -d /nonexistent agent \
    && install -d -m 0700 /run/brain-identity \
    && install -d -m 0755 /run/brain-identity-mounts /usr/local/lib/brain-identity \
    && bun --no-env-file -e 'import { WORKER_FILESYSTEM_FILTER_PROGRAM as filter } from "./node_modules/@schlessera/brain-host-runtime/src/server/worker-filesystem-filter.ts"; \
      import { WORKER_IDENTITY_SUPERVISOR as supervisor } from "./node_modules/@schlessera/brain-host-runtime/src/server/worker-identity-program.ts"; \
      await Bun.write("/usr/local/lib/brain-identity/filter.py", filter); \
      await Bun.write("/usr/local/lib/brain-identity/supervisor.py", supervisor)'
COPY --chmod=0444 identity/helper.py identity/migrate.py LICENSE /usr/local/lib/brain-identity/
COPY --from=helper-build /identity /usr/local/bin/brain-worker-identity
RUN chown 0:10001 /usr/local/bin/brain-worker-identity && chmod 4750 /usr/local/bin/brain-worker-identity
COPY --chmod=0555 identity/entrypoint.sh /usr/local/lib/brain-identity/entrypoint.sh
ENTRYPOINT ["/usr/local/lib/brain-identity/entrypoint.sh"]
CMD ["bun", "--no-env-file", "bin/server.ts"]
ENV BRAIN_UI_WORKER_IDENTITY_HELPER=/usr/local/bin/brain-worker-identity
USER 10001:10001

FROM host
