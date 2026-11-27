# Meus Gastos

Controle de gastos mensal: gastos fixos lançados para os próximos meses e gastos do dia a dia. Funciona no navegador do computador e, instalado na tela inicial do celular, como aplicativo (PWA).

- Telas: `index.html`, `style.css`, `app.js`
- Dados: Supabase (`store.js`), com segurança por linha: cada login só vê o que é dele
- `config.js`: endereço do projeto e chave **pública** (anon) do Supabase. Nunca colocar a chave `service_role` aqui
- Sem `config.js` preenchido, roda em modo demonstração, com os dados só no aparelho
