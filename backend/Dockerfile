FROM node:22-bookworm-slim AS frontend
WORKDIR /ui
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit
COPY frontend/index.html frontend/tsconfig.json ./
COPY frontend/public public
COPY frontend/src src
RUN npm run build

FROM maven:3.9.11-eclipse-temurin-21 AS build
WORKDIR /src
COPY backend/pom.xml .
COPY backend/src src
COPY --from=frontend /ui/dist src/main/resources/static
RUN mvn -B -ntp package

FROM eclipse-temurin:21-jre
WORKDIR /app
COPY --from=build /src/target/backend-0.1.0.jar /app/backend.jar
USER 10001:10001
ENV JAVA_TOOL_OPTIONS="-Djava.awt.headless=true"
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "/app/backend.jar"]
