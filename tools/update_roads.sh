#!/bin/bash
# Rebuild the road files in web/public/roads from OpenStreetMap. The app itself never needs this; run it to refresh the roads.
# Needs Docker, curl, Node 22.18+, and about 9 GB of disk while it works. Delete the valhalla folder first to fetch a newer map.
set -euo pipefail; cd "$(dirname "$0")/.."
DIR="$(realpath -m "${VALHALLA_DIR:-valhalla}")" OUT="${OUT:-web/public/roads}" REGIONS="${REGIONS:-new-york new-jersey pennsylvania connecticut delaware}"
IMAGE=ghcr.io/valhalla/valhalla-scripted@sha256:a570b2f9affe48824841211d90993be913864be77d387d11225fb0c7b5bab8de   # tools/roads/tiles.ts reads this version's file format
mkdir -p "$DIR/pbf" "$DIR/tiles"

if [ ! -e "$DIR/tiles/done" ]; then
  for r in $REGIONS; do f="$DIR/pbf/$r-latest.osm.pbf"; [ -s "$f" ] || { echo "Downloading $r"; curl -fL --retry 3 -o "$f.part" "https://download.geofabrik.de/north-america/us/$r-latest.osm.pbf"; mv "$f.part" "$f"; }; done
  echo "Merging the states into one map"   # building from separate files breaks roads at state lines
  docker run --rm -v "$DIR:/v" debian:stable-slim bash -c "apt-get -qq update >/dev/null && apt-get -qq install -y osmium-tool >/dev/null 2>&1 && osmium merge /v/pbf/*.osm.pbf -o /v/tiles/region.osm.pbf --overwrite"
  echo "Building the road graph (a few minutes)"
  docker run --rm -v "$DIR/tiles:/custom_files" -e serve_tiles=False -e force_rebuild=True -e build_elevation=False -e build_admins=True -e build_time_zones=True "$IMAGE" > "$DIR/build.log" 2>&1 || { tail -20 "$DIR/build.log" >&2; exit 1; }
  docker run --rm -v "$DIR:/v" debian:stable-slim chown -R "$(id -u):$(id -g)" /v   # so you can delete the folder without sudo
  rm -f "$DIR/tiles/region.osm.pbf" "$DIR/tiles/valhalla_tiles.tar"; touch "$DIR/tiles/done"
fi
echo "Packing roads for the browser"
node --max-old-space-size=8000 tools/build_roads.ts "$DIR/tiles/valhalla_tiles" "$OUT" && node tools/build_matrix.ts "$OUT"
[ "$OUT" != web/public/roads ] || echo "Done. Next: npm test && npm run build"
