# syntax=docker/dockerfile:1

# ---- dipendenze ----
FROM node:25-alpine AS deps
ENV ASTRO_TELEMETRY_DISABLED=1
WORKDIR /app
RUN chown node:node /app
USER node
COPY --chown=node:node package.json package-lock.json ./
RUN npm ci

# ---- sviluppo: astro dev con hot reload (usato da compose "dev") ----
FROM deps AS dev
COPY --chown=node:node . .
EXPOSE 4321
CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0"]

# ---- build statica (astro build + indice Pagefind) ----
FROM deps AS build
ARG SITE_URL
ARG BASE_PATH
COPY --chown=node:node . .
RUN npm run build

# ---- anteprima di produzione: nginx non-root con header di sicurezza ----
FROM nginxinc/nginx-unprivileged:stable-alpine AS preview
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
