# Stage 1: Build the application with Gradle
FROM eclipse-temurin:17.0.21.1_2-jdk-noble@sha256:1f007816337aa8825999d48a14f2891baee0a52fafe572c17d0b88ddb4163158 AS builder

WORKDIR /app
ENV GRADLE_USER_HOME=/home/gradle/.gradle

# Copy Gradle wrapper and build files first (for dependency caching)
COPY --chmod=755 gradlew .
COPY gradle ./gradle
COPY build.gradle .
COPY settings.gradle .

# Pre-download dependencies without triggering bootJar
RUN --mount=type=cache,target=/home/gradle/.gradle \
    ./gradlew compileJava -x test --no-daemon -Dorg.gradle.vfs.watch=false

# Copy source code
COPY src ./src

# Build the application, skipping tests
# Add memory settings + disable file watcher
ENV JAVA_TOOL_OPTIONS="-Xmx1g -XX:+UseContainerSupport"
RUN --mount=type=cache,target=/home/gradle/.gradle \
    java -version && javac -version && \
    ./gradlew bootJar --no-daemon -x test -Dorg.gradle.vfs.watch=false --stacktrace --info

# Stage 2: Create the final runtime image
FROM eclipse-temurin:17.0.21.1_2-jre-noble@sha256:115348f555cbf3025f5e4815e942538d642038a74976b6236cd6130f3b039004
WORKDIR /app
ARG PYTHON_PACKAGE_VERSION=3.12.3-0ubuntu2.1
ARG TESSERACT_VERSION=5.3.4-1build5
ARG TESSERACT_POL_VERSION=1:4.1.0-2

COPY src/main/resources/offers/requirements.txt /tmp/leaflet-requirements.txt
RUN apt-get update && apt-get upgrade -y && apt-get install -y --no-install-recommends python3="${PYTHON_PACKAGE_VERSION}" python3-venv="${PYTHON_PACKAGE_VERSION}" \
    tesseract-ocr="${TESSERACT_VERSION}" tesseract-ocr-pol="${TESSERACT_POL_VERSION}" && \
    python3 -m venv /opt/leaflet && /opt/leaflet/bin/pip install --no-cache-dir -r /tmp/leaflet-requirements.txt && \
    /opt/leaflet/bin/python -c "import pdfplumber" && \
    rm -rf /var/lib/apt/lists/* && \
    groupadd --system appgroup && useradd --system --gid appgroup --create-home appuser && \
    install -d -o appuser -g appgroup /var/lib/dishgenie/leaflets

# Copy the built JAR from the builder stage
COPY --from=builder --chown=appuser:appgroup /app/build/libs/*.jar app.jar

USER appuser
ENV LIDL_LEAFLET_PYTHON=/opt/leaflet/bin/python LIDL_LEAFLET_WORK_DIR=/var/lib/dishgenie/leaflets
COPY config/offers/ocr-header.png /tmp/ocr-header.png
RUN tesseract /tmp/ocr-header.png /tmp/ocr-header -l pol --psm 6 && \
    grep -Fq '7.12 do 13.12' /tmp/ocr-header.txt && \
    rm /tmp/ocr-header.txt

EXPOSE 8080
ENTRYPOINT ["java", "-jar", "app.jar"]
