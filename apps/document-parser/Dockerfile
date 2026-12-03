FROM node:22-alpine AS build
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable && apk add --no-cache build-base
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/document-parser/package.json apps/document-parser/package.json
COPY packages/documents/package.json packages/documents/package.json
RUN pnpm install --frozen-lockfile --filter @lokr/document-parser... --fetch-timeout=600000 --fetch-retries=5 --network-concurrency=1
COPY apps/document-parser apps/document-parser
COPY packages/documents packages/documents
RUN gcc -O2 -std=c11 -Wall -Wextra -Werror -o /usr/local/bin/parser-supervisor apps/document-parser/src/supervisor.c \
 && gcc -O2 -std=c11 -Wall -Wextra -Werror -o /usr/local/bin/parser-bridge apps/document-parser/src/bridge.c \
 && apps/document-parser/node_modules/.bin/tsc --target ES2022 --module NodeNext --moduleResolution NodeNext --strict --skipLibCheck --rootDir /app --outDir /app/dist apps/document-parser/src/child.ts \
 && cp /app/dist/apps/document-parser/src/*.js /app/apps/document-parser/src/ \
 && cp /app/dist/packages/documents/src/*.js /app/packages/documents/src/

FROM node:22-alpine AS runner
WORKDIR /app
COPY --from=build /usr/local/bin/parser-supervisor /usr/local/bin/parser-bridge /usr/local/bin/
COPY --from=build /app/node_modules /app/node_modules
COPY --from=build /app/packages/documents /app/packages/documents
COPY --from=build /app/apps/document-parser/src/*.js /app/apps/document-parser/src/
COPY --from=build /app/package.json /app/package.json
COPY --from=build /app/apps/document-parser/package.json /app/apps/document-parser/package.json
USER 20001:21000
CMD ["/usr/local/bin/parser-supervisor"]
