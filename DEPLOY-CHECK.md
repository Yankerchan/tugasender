# TugaSender — checagem do deploy no Render

## O erro: "Cannot GET /"

Se o site `tugasender.onrender.com` mostra **"Cannot GET /"**, o servidor
Node/Express subiu, mas a página do app não foi encontrada. O Express
responde essa mensagem quando nenhuma rota serve a página inicial.

## Causa mais comum (verifique primeiro)

No GitHub, os arquivos **`server.js`**, **`package.json`** e a pasta
**`public/`** precisam estar **no TOPO do repositório** — na raiz, sem
estar dentro de nenhuma pasta.

✅ Certo (topo do repositório):
```
tugasender/
├── server.js
├── package.json
├── render.yaml
└── public/
    └── index.html
```

❌ Errado — tudo dentro de uma subpasta:
```
tugasender/
└── tugasender-servidor/
    ├── server.js
    ├── package.json
    └── public/
        └── index.html
```
Nesse caso o Render roda o servidor a partir da raiz, não encontra a
pasta `public/` no lugar certo e mostra "Cannot GET /".

❌ Errado — só o arquivo `.zip` no repositório:
```
tugasender/
└── tugasender-servidor.zip
```
O Render não extrai zip. Suba os arquivos soltos, não o zip.

## Como corrigir no GitHub

1. Abra o repositório no GitHub e confira a lista de arquivos na página
   inicial dele: `server.js`, `package.json` e a pasta `public/` precisam
   aparecer ali, direto na raiz.
2. Se estiverem dentro de uma subpasta, apague o que está errado e suba
   de novo: **Add file → Upload files**, arrastando os arquivos da pasta
   `tugasender-servidor/` já extraída (não o zip).
3. Confira que dentro de `public/` existe o arquivo `index.html`.

## Como fazer o Render pegar a correção

Depois de corrigir o GitHub, no painel do Render, no serviço
`tugasender`:
- **Manual Deploy → Clear build cache & deploy** (recomendado: limpa o
  cache do deploy antigo), ou
- apague o serviço antigo (**Settings → Delete Web Service**) e crie um
  novo do zero apontando para o mesmo repositório.

Depois do deploy, abra `https://tugasender.onrender.com` — tem que abrir
a tela de criar conta / entrar do TugaSender, não "Cannot GET /".

## O que foi corrigido no código

- `server.js` agora tem rota explícita `GET /` servindo
  `public/index.html` com caminho absoluto, e um fallback que serve o
  `index.html` para qualquer rota que não comece com `/api`.
- Na inicialização, o servidor avisa no log se `public/index.html` não
  existir e lista os arquivos da pasta do deploy (para confirmar no log
  do Render onde os arquivos realmente estão).
- Adicionado `render.yaml` na raiz do projeto, para o Render usar
  `npm install` e `node server.js` a partir da raiz do repositório.
