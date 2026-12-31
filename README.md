# Wing It
A tap-to-fly game with your own pictures and sounds.

## Play
Download the zip for your system from **Releases**, unzip, run `WingIt` (`WingIt.exe` on Windows).

## Run from source (Node 20, .NET 8 SDK)
    cd client && npm install && npm run build
    cd ../host && dotnet run

## Publish a release
    git tag v1.0.0 && git push origin v1.0.0
