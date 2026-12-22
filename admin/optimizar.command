#!/bin/zsh
# Doble clic: crea las versiones ligeras de las fotos y vídeos que falten (ver optimizar.swift)
cd "$(dirname "$0")"
[ -d /Library/Developer/CommandLineTools ] && export DEVELOPER_DIR=/Library/Developer/CommandLineTools
swift -suppress-warnings optimizar.swift "$(cd .. && pwd)"
