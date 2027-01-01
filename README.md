# Estudo OBMEP

App de estudo que eu fiz para treinar para a OBMEP (Nível 3). Roda no próprio computador, sem internet, numa janela própria do Chrome ou do Edge.

## Demonstração

https://github.com/user-attachments/assets/9147d01a-3385-48a5-ae8e-68f3b9d04414

## O que ele faz

- **Treino do dia:** junta as revisões vencidas, questões novas e uma "irmã" de cada revisão (repetição espaçada).
- **Tela da questão:** recorte da prova oficial, cronômetro, cartão A–E com nível de confiança (certeza, dúvida, chute) e correção pelo gabarito oficial.
- **Caderno de erros:** cada erro é classificado (Conceito, Conta, Tempo, Rigor, Leitura) com onde o raciocínio quebrou, e vira flashcard.
- **Protocolos e Ideias:** estratégias que funcionam, organizadas do geral para o específico, ligadas aos princípios por trás delas.
- **Simulado:** prova inteira em modo prova (2h30, cartão-resposta), liberado a cada 15 dias.
- **Evolução:** acerto por assunto, tempo, calibração da confiança, retenção e semana a semana.

## Tecnologias

- Servidor local em **Node.js** (`servidor/server.js`), com testes em `servidor/test/`
- Front-end em **HTML, CSS e JavaScript** puro (`web/`)
- Scripts em **Python** e JavaScript para registrar treinos e calcular placar e revisões (`ferramentas/`)
- `iniciar.bat` abre o app e, se faltar o Node.js, baixa uma cópia oficial só dentro da pasta

## Como rodar

1. Baixe o repositório e dê dois cliques em `iniciar.bat` (Windows).
2. O app abre numa janela própria.

> As provas, os recortes oficiais da OBMEP e os meus dados de estudo não estão no repositório. Para usar com questões, coloque as provas oficiais (disponíveis no site da OBMEP) na pasta `provas/`.
