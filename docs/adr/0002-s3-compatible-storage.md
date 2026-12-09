# ADR 0002: Local S3-compatible storage (VersityGW instead of MinIO)

Status: accepted (verify during Phase 1)

## Context

The original plan used MinIO for local object storage. In December 2026, MinIO's community edition is
archived upstream and the official Docker images were withdrawn, leaving only third-party rebuilds.

## Decision

Use VersityGW (Apache-2.0, actively maintained, official Docker image, POSIX backend) locally. The
application talks to storage only through an S3 client behind a StorageProvider interface, so the
backend can be swapped for AWS S3 or Cloudflare R2 by configuration.

## Consequences

- The POSIX backend needs a filesystem with extended-attribute support. Use the named Docker volume
  provided in docker-compose.yml; do not bind-mount a Windows (NTFS) folder.
- The API and worker create the bucket on startup if it does not exist.
- If VersityGW causes problems, fall back to another maintained S3-compatible server (for example
  Garage or SeaweedFS) with no application code change.
