# Neon Paper — Arena de Territórios

Jogo web de conquista de território inspirado em Paper.io 2. Usa só HTML5 Canvas, CSS e JavaScript moderno. Não precisa de build nem de backend pago.

## Como jogar

1. **Offline:** clique em **Jogar Offline**. Você entra na arena com 8 bots.
2. **Multiplayer:** um jogador clica em **Criar sala** e recebe um código de 4 caracteres. Os amigos digitam o código em **Entrar na sala**. O anfitrião inicia a partida.
3. **Movimento:** no PC, o jogador segue o mouse. No celular, arraste o dedo na tela para usar o joystick virtual.
4. **Captura:** saia da sua área colorida. Você deixa um rastro. Volte ao seu território para fechar o loop. A área interna vira sua.
5. **Eliminação e tomada:** cruze o rastro de outro jogador para eliminá-lo e **tomar todo o território dele**. A borda da arena é uma parede: você não morre ao encostar nela. Cruzar o próprio rastro também não mata: o loop fecha no ponto do cruzamento e captura a área. Jogadores eliminados renascem em uma nova base após alguns segundos.
6. **Objetivo:** ter o maior percentual do mapa. O placar no topo mostra os líderes em tempo real.
7. **Sequência:** capturas em até 9 segundos uma da outra aumentam a sequência e multiplicam o XP (até x3). Os desafios de hoje ficam no menu e dão XP extra.

## Progresso

O progresso fica no `localStorage` do navegador:

- **XP:** ganho ao capturar células (0,7 XP por célula) e ao eliminar oponentes (60 XP).
- **Patentes:** Bronze (0), Prata (300), Ouro (800), Platina (1.600), Diamante (2.800), Mestre (4.500).
- **Skins:** 17 opções. Três estão livres. As outras exigem patentes ou metas: 5% do mapa, 10% do mapa, 40 células em um loop, 100 células em um loop, 3 eliminações, 10 eliminações, 12 loops ou 1.200 células capturadas no total.
- O apelido, a skin selecionada, o som e as estatísticas também são salvos.

## Multiplayer

- Usa a biblioteca **PeerJS 1.5.4** por CDN (unpkg, com fallback para jsDelivr) e o broker público gratuito do PeerJS, sempre por TLS (https/wss). Não precisa de chave nem de servidor próprio. O script só é carregado quando você cria ou entra em uma sala; o modo offline não faz conexões de rede.
- O anfitrião é a autoridade da partida. Ele simula o mundo, valida colisões e envia o estado por conexões P2P (WebRTC). Os convidados enviam só a direção do movimento.
- O estado do território vai em formato comprimido (RLE no primeiro envio e diferenças depois), a cerca de 16 vezes por segundo.
- Limite de 8 jogadores por sala, incluindo o anfitrião.
- A sala só aceita novos jogadores antes de a partida começar.
- O modo offline não usa rede. Depois de carregada a página, ele funciona sem internet.
- Para criar ou entrar em uma sala, é preciso internet, porque o PeerJS usa um servidor público para trocar os códigos de conexão. Em redes muito restritas, o WebRTC pode ser bloqueado.

## Rodar localmente

```bash
cd paper-arena
python3 -m http.server 8080
# abra http://localhost:8080
```

Também funciona em qualquer hospedagem estática (Freebuff, GitHub Pages, Netlify, Vercel e similares). Publique a pasta `paper-arena` como site estático. Use HTTPS para o multiplayer funcionar melhor e para o botão de copiar código usar a área de transferência.

## Android (APK)

Baixe o APK na página de releases: **https://github.com/SysArchX/neon-paper-arena/releases/latest** (arquivo `NeonPaper-1.0.2.apk`).

- Requer Android 8.0 (API 26) ou superior.
- O app é um WebView offline: o jogo fica dentro do APK e abre sem internet. O multiplayer usa internet. O APK tem cerca de 230 KB porque o jogo é só código (HTML, CSS e JavaScript); não há imagens nem áudio externos.
- Se o app não conseguir iniciar, ele mostra o motivo na tela em vez de fechar.
- No celular, baixe o APK, permita “instalar apps desconhecidos” para o navegador ou gerenciador de arquivos e abra o arquivo para instalar.
- O APK é assinado com uma chave RSA 4096 própria. A chave privada e a senha ficam fora do repositório; guarde-as para conseguir publicar atualizações futuras.

Para compilar:

```bash
cd android
./gradlew assembleRelease
# saída: android/app/build/outputs/apk/release/app-release.apk
```

O build de release precisa de `android/keystore.properties` (não versionado) com `storeFile`, `storePassword`, `keyAlias` e `keyPassword`. Sem esse arquivo, o Gradle gera um APK de release sem assinatura, que não pode ser instalado.

### Segurança do APK

- Única permissão: `INTERNET`, usada só pelo multiplayer opcional.
- Tráfego sem criptografia (HTTP) bloqueado; o multiplayer usa HTTPS/WSS e erros de certificado são cancelados.
- Backup e transferência de dados do app desativados (`allowBackup=false`).
- Sem ponte JavaScript (`addJavascriptInterface`), sem depuração remota; a navegação principal fica restrita à página local empacotada.
- O WebView bloqueia conteúdo misto, acesso a `content://` e acesso de arquivos locais a outras origens.
- Os arquivos web são copiados do repositório para `assets/www` durante o build; nada de testes, chaves ou documentação entra no APK.

## Arquivos

```
index.html          estrutura das telas (menu, lobby e jogo)
css/style.css       visual responsivo, animações e HUD
js/config.js        constantes, patentes, skins, perfil e utilidades
js/audio.js         efeitos sonoros sintetizados (Web Audio API)
js/skins.js         desenho das skins e dos padrões
js/world.js         grade, captura por flood fill, eliminação, bots e RLE
js/renderer.js      câmera, arena, territórios, rastros, partículas e minimapa
js/net.js           salas PeerJS (anfitrião e convidado)
js/app.js           interface, loop do jogo, input, HUD e progressão
favicon.svg         ícone do site
android/            projeto Android (WebView) que gera o APK
```

## Controles

- **Mouse:** mova para guiar. Clique para fixar a direção do clique.
- **Regras:** a borda é parede, não mata. Cruzar o próprio rastro fecha o loop e captura. Cruzar o rastro de um oponente toma todo o território dele.
- **Toque:** arraste em qualquer ponto da tela para abrir o joystick.
- **Esc:** abre e fecha o menu de pausa. No offline, a partida pausa. No multiplayer, ela continua.
- **♪ / ✕:** liga ou desliga o som; fecha o menu de pausa.

## Observações técnicas

- A arena tem 384 × 384 células (2.688 × 2.688 unidades).
- A captura usa flood fill a partir da borda: toda célula não pertencente ao jogador que não consegue alcançar a borda fica presa pelo rastro e pelo território e é anexada. Território de oponentes dentro do loop também é tomado.
- Loops muito pequenos (menos de 6 células de rastro ou 3 células internas) são cancelados sem captura.
- Os bots planejam loops retangulares, evitam as bordas, voltam em segurança para o próprio território e tentam cruzar rastros próximos para tomar o território do oponente.
- Cruzar o rastro de um oponente elimina a vítima e transfere todas as células dela para quem cruzou. Mortes por outros motivos deixam o território vazio.
- Os desafios diários (células, eliminações e loops) ficam salvos no perfil e são renovados a cada dia.
- Os sons são gerados em tempo real. Não há arquivos de áudio, imagens externas nem fontes remotas.
