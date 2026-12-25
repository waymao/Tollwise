#!/bin/bash
# usage: dl.sh OUT URL   (fetches a public agency document)
curl -sSL --compressed --max-time 90 -o "$1" -w "%{http_code} %{content_type} %{size_download} $1\n" "$2"
