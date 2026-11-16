FROM node:22-alpine
# ping, arping, ip 는 alpine 의 busybox 에 들어 있어 따로 설치할 것이 없다.
WORKDIR /app
COPY scanner.js .
CMD ["node", "scanner.js"]
