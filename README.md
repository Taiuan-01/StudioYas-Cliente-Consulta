# Agendamento Yasmim Nails

Projeto das clientes para a Vercel. Conecte ambos os projetos ao mesmo PostgreSQL usando DATABASE_URL. No projeto da agenda, configure também STUDIO_OWNER_PASSWORD para gerenciar contatos e concluir atendimentos em /dona. A página inicial da agenda mostra apenas dias, sem login.

Na página das clientes, o botão "Meus agendamentos" abre o acesso privado. A cliente informa o nome e o telefone usados no agendamento; a sessão mostra somente os horários associados a essa identidade.

Após concluir um atendimento em /dona, selecione Concluídos e use Enviar avaliação para compartilhar o convite pelo WhatsApp. A cliente responde de 0 a 5 e informa se recomendaria o atendimento.

Execute npm install e publique esta pasta como um projeto separado na Vercel. As variáveis precisam estar no ambiente de produção. Consulte README do projeto original para os testes.
