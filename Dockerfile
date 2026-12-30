FROM node:22-bookworm-slim
WORKDIR /app
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg ca-certificates \
    && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server.mjs tts.mjs isolated-demo.mjs syllables.mjs recognition.mjs assessment.mjs practice-decision.mjs history.mjs curriculum.mjs tone.mjs hospital.mjs pictures.mjs families.mjs wechat.mjs audio.mjs providers.mjs evaluation.mjs eval-content.mjs pinyin-parts.mjs coach.mjs training-progress.mjs training-cycle.mjs practice-route.mjs card-main.mjs ./
COPY content ./content
COPY public ./public
ENV NODE_ENV=production
ENV PORT=3000
ENV DATA_DIR=/data
EXPOSE 3000
HEALTHCHECK --interval=20s --timeout=3s --retries=5 CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.mjs"]
