FROM node:24-bookworm
WORKDIR /opt/sandbox
RUN npm install --global @anthropic-ai/claude-code@2.1.353 && npm install --no-save ws@8.21.0
COPY container.mjs workspace.mjs library.mjs ./
USER node
CMD ["node","container.mjs"]
