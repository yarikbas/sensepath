# Build
FROM node:22-alpine AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npx ng build

# Run: static files behind nginx (non-root, port 8080); /api is proxied to the gateway.
FROM nginxinc/nginx-unprivileged:1.29-alpine
COPY nginx.conf.template /etc/nginx/templates/default.conf.template
ENV GATEWAY_URL=http://gateway:8080 \
    STORAGE_URL=http://seaweedfs:8333
COPY --from=build /src/dist/web/browser /usr/share/nginx/html
EXPOSE 8080
