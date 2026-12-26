# The images of a release, for .github/workflows/release.yml. To build and run
# your own checkout, docker compose is enough.
#
#   docker buildx bake -f docker-bake.hcl            # the images, for this machine
#   docker buildx bake -f docker-bake.hcl --print    # what it would build
#   docker buildx bake -f docker-bake.hcl website    # flawtrail.com (.github/workflows/website.yml)
#
# With -f, because it would read docker-compose.yml as well, which needs a .env.

# Where they go: ghcr.io/<owner>/<repository>. The image name comes after it.
variable "IMAGES" { default = "flawtrail" }
variable "VERSION" { default = "dev" }
# "-amd64" or "-arm64" while a release is being put together.
variable "SUFFIX" { default = "" }
# The repository on the web, and the commit.
variable "SOURCE" { default = "" }
variable "REVISION" { default = "" }

group "default" {
  targets = ["web", "worker", "plugin-host", "tools"]
}

target "common" {
  context = "."
  labels = {
    "org.opencontainers.image.version"     = VERSION
    "org.opencontainers.image.source"      = SOURCE
    "org.opencontainers.image.revision"    = REVISION
    "org.opencontainers.image.licenses"    = "AGPL-3.0-only"
    "org.opencontainers.image.description" = "Open source pentest reporting you host yourself"
  }
}

target "image" {
  inherits = ["common"]
  name     = name
  matrix   = { name = ["web", "worker", "plugin-host", "tools"] }
  target   = name
  tags     = ["${IMAGES}/${name}:${VERSION}${SUFFIX}"]
  args     = { SOURCE_URL = SOURCE == "" ? null : "${SOURCE}/tree/v${VERSION}" }
}

target "website" {
  inherits = ["common"]
  target   = "website"
  tags     = ["${IMAGES}/website:${VERSION}", "${IMAGES}/website:latest"]
}
