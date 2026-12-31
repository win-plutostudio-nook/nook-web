# Build a static release independently from the API container.
# docker buildx build --output type=local,dest=dist .
FROM node:24-bookworm-slim AS build
WORKDIR /web
COPY package*.json ./
RUN npm ci --ignore-scripts --no-fund --no-audit
COPY . .
RUN npm run build

FROM scratch
COPY --from=build /web/dist/ /
