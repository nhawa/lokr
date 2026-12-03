FROM alpine:3.21 AS build
RUN apk add --no-cache build-base
WORKDIR /src
COPY deploy/self-hosted/resume-ownership/resume-ownership.c .
RUN cc -std=c11 -O2 -Wall -Wextra -Werror -o resume-ownership resume-ownership.c

FROM alpine:3.21
COPY --from=build /src/resume-ownership /usr/local/bin/resume-ownership
ENTRYPOINT ["/usr/local/bin/resume-ownership"]
