# תיק צ׳יק on Railway: one Node server, with Chromium for the reports and the morning alerts (the page runs headless).
FROM node:22-bookworm-slim
ENV NODE_ENV=production PLAYWRIGHT_BROWSERS_PATH=/ms-playwright TZ=Asia/Jerusalem
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npx playwright install --with-deps chromium && apt-get update && apt-get install -y --no-install-recommends fonts-noto-core fonts-dejavu-core && rm -rf /var/lib/apt/lists/* /root/.npm
# 28.12: the browser gates the deploy too. The fast tests never launch it, so a Chromium that does not start in this image
# (a playwright bump, a missing library) fails the build here and the live site keeps the previous version.
RUN node -e "import('playwright').then(async({chromium})=>{const b=await chromium.launch({args:['--disable-dev-shm-usage']});console.log('chromium',b.version());await b.close()})"
COPY . .
RUN node tools/build.js
# The unit tests gate the deploy: a red test fails the build, so the live site keeps the previous version (the court of 1.12).
RUN env -u NODE_ENV npm test
# 28.12: the headless browser runs as the image's user "node", not as root, with none of the server's keys (server/headless.js).
# Chromium's own sandbox cannot start on Railway. Set after the tests, which run here as they do everywhere else.
ENV HL_UID=1000
EXPOSE 3000
CMD ["node","--disable-warning=ExperimentalWarning","server/index.js"]
