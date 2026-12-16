# Arquivos .proto do Riva

Copiados de https://github.com/nvidia-riva/common (pasta `riva/proto/`), branch `main`, commit `268890b7286031a6d4950e34f7ce13ed0d4ce621`.
O repositório só tem tags até `r2.19.0` (não existe tag para o cliente 2.28.0), por isso foi usado o `main`.

Arquivos: `riva_asr.proto`, `riva_tts.proto`, `riva_audio.proto`, `riva_common.proto`. Não foram editados.
Pacotes: `nvidia.riva.asr` (RivaSpeechRecognition), `nvidia.riva.tts` (RivaSpeechSynthesis).
Os imports usam `riva/proto/...`, então `src/lib/riva.ts` carrega com `includeDirs: [proto]`.
