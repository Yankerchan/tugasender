# TugaSender — servidor próprio

App de mensagens estilo Telegram com WhatsApp, com servidor próprio.
Cada pessoa cria a própria conta dentro do app (nome, @usuário e PIN) —
ninguém precisa usar a mesma conta do Muse.

## O que tem
- Contas dentro do app: nome, @usuário e PIN
- Conversas diretas (buscar pessoa pelo @) e grupos
- Mensagens em tempo real (WebSocket), com horário e tiques ✓ / ✓✓
- Contador de não lidas
- Abas Conversas / Status / Ligações, com **histórico de ligações**
- **Ligações de voz e vídeo (WebRTC)**: botões 📞 e 📹 na conversa,
  tela de ligação recebida (atender/recusar), tela em ligação com
  mudo, câmera, alto-falante e encerrar, e registro da ligação na
  conversa (ex.: "Chamada de voz — 2 min")
- Botão de voltar em todas as telas
- Configurações estilo Telegram: notificações, sons, modo escuro,
  salvar mídia, confirmação de leitura
- Perfil com foto e **banner atrás da foto** (dá para trocar os dois)

## Voz e vídeo — como funciona
As ligações usam **WebRTC**: o áudio e o vídeo vão direto de um celular
para o outro, sem passar pelo servidor. O servidor só faz a
"sinalização" — apresenta quem liga e quem atende e troca os dados de
conexão (oferta, resposta e candidatos ICE) pelo WebSocket que já
existia. Por isso as ligações precisam de:
- **HTTPS**: o navegador só libera microfone e câmera em site seguro.
  No Render o endereço já é `https://...`, então funciona. Em
  `http://localhost:3000` também funciona, porque o navegador trata o
  localhost como seguro.
- **Permissão de microfone e câmera**: na primeira ligação o navegador
  pede; é só permitir. Se recusar, a ligação não conecta — libere no
  cadeado ao lado do endereço do navegador.
- **STUN**: o app já usa o STUN público do Google
  (`stun:stun.l.google.com:19302`) para descobrir o endereço de cada
  aparelho. A maioria das ligações funciona só com ele.

### TURN (só se a ligação falhar em alguma rede)
Em redes com NAT restrito (algumas empresas, Wi-Fi público ou 4G),
o STUN não basta e a ligação não conecta. Aí entra um servidor **TURN**,
que repassa o áudio/vídeo. Um TURN gratuito:
1. Crie uma conta grátis em https://www.metered.ca/ (plano gratuito
   inclui TURN).
2. No painel, copie o **TURN server URL**, o **username** e a
   **credential**.
3. No arquivo `public/index.html`, preencha o objeto `TURN_CONFIG`:
   ```js
   const TURN_CONFIG = {
     urls: 'turn:standard.relay.metered.ca:80',
     username: 'SEU_USERNAME',
     credential: 'SUA_CREDENTIAL'
   };
   ```
   Não coloque essas credenciais em lugar público — elas ficam no seu
   código e só quem tem o código as vê.
4. Suba de novo para o Render. Ligações em grupo ainda não estão
   incluídas: voz e vídeo funcionam em conversas diretas (1 para 1).

## Rodar no seu computador
```bash
cd tugasender-servidor
npm install
node server.js
```
Abra http://localhost:3000 no navegador.

## Hospedar grátis no Render (passo a passo)
1. Crie uma conta em https://render.com (grátis) e confirme o e-mail.
2. Suba esta pasta para um repositório no GitHub (ou use o Render com
   upload direto, se disponível na sua conta):
   - No GitHub, crie um repositório novo chamado `tugasender`.
   - Envie todos os arquivos desta pasta (`server.js`, `package.json`,
     pasta `public/`, `README.md`).
3. No Render, clique em **New + → Web Service** e escolha o repositório
   `tugasender`.
4. Preencha:
   - **Name:** `tugasender`
   - **Environment:** `Node`
   - **Build Command:** `npm install`
   - **Start Command:** `node server.js`
   - **Instance Type:** `Free`
5. Clique em **Create Web Service** e espere o deploy terminar.
6. O Render vai mostrar um endereço, parecido com
   `https://tugasender.onrender.com`. Esse é o endereço do seu app.
   Guarde-o: é ele que você manda para as outras pessoas.

> O plano gratuito do Render "dorme" depois de um tempo sem uso: a
> primeira pessoa a abrir pode esperar uns 30–60 segundos até o
> servidor acordar. Isso é normal no plano grátis.

## Como outra pessoa entra
1. Ela abre o endereço do Render no celular ou no computador.
2. Clica em **Criar minha conta**, coloca nome, @usuário e PIN.
3. Ela te passa o @ dela (ou você passa o seu para ela).
4. Um procura o outro pelo @, abre a conversa e pronto — as mensagens
   chegam em poucos segundos, nos dois aparelhos.

## Limitação importante
Os dados (contas, conversas e mensagens) ficam salvos no arquivo
`data.json`, dentro do servidor. No plano gratuito do Render, esse
arquivo pode ser apagado quando o serviço reinicia. Para guardar as
mensagens para sempre, o próximo passo é trocar o `data.json` por um
banco de dados (por exemplo, o PostgreSQL gratuito do próprio Render).

## Arquivos
- `server.js` — servidor (Express + WebSocket) e API
- `package.json` — dependências e comando de início
- `public/index.html` — o app inteiro (tela única)
- `data.json` — criado sozinho na primeira execução, com os dados
