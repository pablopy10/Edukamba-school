import { Link } from "react-router-dom";
import { LegalLayout } from "@/components/LegalLayout";

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="space-y-3">
    <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
    <div className="space-y-3 text-sm leading-relaxed text-muted-foreground">{children}</div>
  </section>
);

const Termos = () => {
  return (
    <LegalLayout title="Termos & Condições" updatedAt="10 de Dezembro de 2026">
      <p className="text-base text-muted-foreground">
        Bem-vindo ao Edukamba. Estes Termos & Condições regulam o acesso e a utilização da
        plataforma de gestão escolar Edukamba ("plataforma", "serviço"). Ao usar o serviço,
        concorda em cumprir estes termos.
      </p>

      <Section title="1. Aceitação dos termos">
        <p>
          Ao criar uma conta, aceitar um convite ou utilizar a plataforma, declara ter lido,
          compreendido e aceite estes Termos & Condições. Se não concordar com qualquer parte,
          não deverá utilizar o serviço.
        </p>
        <p>
          A activação da subscrição paga pela escola implica a aceitação expressa destes Termos
          por um administrador autorizado da escola.
        </p>
      </Section>

      <Section title="2. Partes e âmbito">
        <p>
          O cliente contratante do serviço é a <strong className="text-foreground">escola</strong>{" "}
          (ou entidade educativa) que cria a conta institucional. Os{" "}
          <strong className="text-foreground">utilizadores</strong> (administradores, docentes,
          funcionários, encarregados de educação e alunos, quando aplicável) acedem à plataforma
          por convite ou associação a essa escola e devem cumprir estes Termos no uso que fazem
          do serviço.
        </p>
        <p>
          A escola é responsável por gerir os acessos dos seus utilizadores e por assegurar que
          estes utilizam a plataforma de forma adequada e lícita.
        </p>
      </Section>

      <Section title="3. Conta de utilizador">
        <p>
          O acesso ao Edukamba é feito por convite ou registo institucional. As credenciais são
          pessoais e intransmissíveis. É responsável por manter a confidencialidade da sua
          password e por todas as actividades que ocorram na sua conta.
        </p>
      </Section>

      <Section title="4. Utilização aceitável">
        <p>Concorda em não utilizar a plataforma para:</p>
        <ul className="ml-4 list-disc space-y-1">
          <li>Aceder a dados de outros utilizadores ou escolas sem autorização;</li>
          <li>Carregar conteúdo ilegal, ofensivo ou que viole direitos de terceiros;</li>
          <li>Interferir com o funcionamento normal do serviço;</li>
          <li>Tentar contornar os mecanismos de segurança da plataforma.</li>
        </ul>
      </Section>

      <Section title="5. Subscrição e pagamentos">
        <p>
          Novas escolas podem beneficiar de um <strong className="text-foreground">período de
          avaliação (trial)</strong>, tipicamente de 30 dias, durante o qual podem utilizar a
          plataforma sem cobrança da subscrição. Durante o trial, a escola pode configurar o
          ciclo de pagamento e o número de alunos acordados.
        </p>
        <p>
          Para passar a subscrição paga, um administrador da escola deve{" "}
          <strong className="text-foreground">activar a subscrição</strong> na área de Definições
          (Subscrição), indicando o ciclo de pagamento, o número de alunos acordados e aceitando
          estes Termos & Condições. Com a activação, a escola deixa o trial e é cobrada de
          imediato.
        </p>
        <p>
          O Edukamba opera por subscrição com base no{" "}
          <strong className="text-foreground">número de alunos acordados</strong> (não no número
          real de alunos registados no sistema em cada momento) e no ciclo de pagamento
          escolhido:
        </p>
        <ul className="ml-4 list-disc space-y-1">
          <li>
            <strong className="text-foreground">Ciclo anual:</strong> 1000 Kz por aluno acordado,
            por período anual;
          </li>
          <li>
            <strong className="text-foreground">Ciclo semestral:</strong> 1200 Kz por aluno
            acordado, por período semestral.
          </li>
        </ul>
        <p>
          O número de alunos acordados só pode ser alterado na renovação do ciclo (anual ou
          semestral). Alterações de preço ou de ciclo comunicadas pela Edukamba aplicam-se na
          renovação seguinte, salvo acordo em contrário.
        </p>
        <p>
          As facturas da subscrição são emitidas na activação e nas renovações, com o valor
          correspondente aos alunos acordados e ao ciclo escolhido. O pagamento é devido na data
          indicada na fatura. A escola pode anexar comprovativos de pagamento na plataforma para
          validação.
        </p>
        <p>
          Os preços e condições comerciais em vigor estão disponíveis na área de Subscrição da
          plataforma.
        </p>
      </Section>

      <Section title="6. Dados e privacidade">
        <p>
          O tratamento de dados pessoais no âmbito do Edukamba rege-se pela nossa{" "}
          <Link
            to="/privacidade"
            className="font-medium text-pastel-blue-foreground hover:underline"
          >
            Política de Privacidade
          </Link>
          . Os dados académicos, financeiros e de gestão introduzidos pela escola permanecem
          propriedade da escola; a Edukamba trata-os apenas para prestar o serviço e cumprir
          obrigações legais.
        </p>
      </Section>

      <Section title="7. Propriedade intelectual">
        <p>
          Todo o software, design, marca e conteúdo da plataforma são propriedade do Edukamba
          ou licenciados ao Edukamba. Os dados introduzidos pela escola permanecem propriedade
          da escola.
        </p>
      </Section>

      <Section title="8. Limitação de responsabilidade">
        <p>
          O serviço é fornecido "como está". O Edukamba envida os melhores esforços para
          assegurar a disponibilidade e segurança da plataforma, mas não garante operação
          ininterrupta nem livre de erros.
        </p>
      </Section>

      <Section title="9. Cancelamento">
        <p>
          A escola pode cancelar a subscrição a qualquer momento. Após o cancelamento, os dados
          ficarão disponíveis para exportação durante 30 dias e serão posteriormente eliminados,
          salvo obrigação legal de conservação.
        </p>
      </Section>

      <Section title="10. Alterações aos termos">
        <p>
          Podemos actualizar estes termos periodicamente. Alterações significativas serão
          comunicadas por email com pelo menos 30 dias de antecedência.
        </p>
      </Section>

      <Section title="11. Lei aplicável">
        <p>
          Estes Termos & Condições regem-se pela lei da República de Angola. Qualquer litígio
          decorrente da utilização do serviço será submetido aos tribunais competentes em Angola,
          sem prejuízo de normas imperativas de protecção do consumidor que eventualmente
          se apliquem.
        </p>
      </Section>

      <Section title="12. Contacto">
        <p>
          Para questões relacionadas com estes termos, contacte-nos através de{" "}
          <a
            href="mailto:contacto@edukamba.ao"
            className="font-medium text-pastel-blue-foreground hover:underline"
          >
            contacto@edukamba.ao
          </a>
          .
        </p>
      </Section>
    </LegalLayout>
  );
};

export default Termos;
