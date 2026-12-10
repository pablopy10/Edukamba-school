import type { SchoolWebsiteContent, SchoolWebsitePayload } from "./types";

export function buildDemoWebsite(schoolName = "Colégio Horizonte"): SchoolWebsiteContent {
  return {
    slug: "colegio-horizonte",
    is_published: false,
    template_id: "modern-academy",
    primary_color: "#0F4C81",
    secondary_color: "#E8B86D",
    font_pair: "editorial",
    hero_title: `${schoolName}: onde o futuro começa`,
    hero_subtitle:
      "Formação académica de excelência, valores sólidos e um ambiente seguro para cada aluno crescer com confiança.",
    hero_badge: "Matrículas Abertas 2026/2027",
    hero_media_url:
      "https://images.unsplash.com/photo-1580582932707-520aed937b7b?auto=format&fit=crop&w=1600&q=80",
    hero_cta_text: "Fazer Pré-Matrícula",
    about_title: "Sobre a nossa escola",
    about_description:
      "Somos uma comunidade educativa comprometida com o desenvolvimento integral dos alunos — académico, humano e cívico.",
    mission:
      "Preparar cidadãos competentes, éticos e preparados para os desafios do século XXI.",
    vision: "Ser referência em educação de qualidade em Angola.",
    values: [
      { label: "Excelência", description: "Padrões elevados em cada aula." },
      { label: "Respeito", description: "Comunidade inclusiva e acolhedora." },
      { label: "Inovação", description: "Metodologias activas e tecnologia." },
    ],
    director_quote: {
      name: "Dra. Ana Moreira",
      role: "Directora Pedagógica",
      quote:
        "Acreditamos que cada criança tem um potencial único. O nosso papel é criar as condições para que ele floresça.",
      photo_url:
        "https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?auto=format&fit=crop&w=400&q=80",
    },
    stats: [
      { label: "Anos de Excelência", value: "18+" },
      { label: "Taxa de Aprovação", value: "98%" },
      { label: "Alunos Activos", value: "1.200+" },
      { label: "Docentes", value: "85" },
    ],
    gallery: [
      {
        url: "https://images.unsplash.com/photo-1509062522246-3755977927d7?auto=format&fit=crop&w=1200&q=80",
        caption: "Salas de aula modernas",
        category: "Salas",
      },
      {
        url: "https://images.unsplash.com/photo-1532094349884-543bc11b234d?auto=format&fit=crop&w=1200&q=80",
        caption: "Laboratório de ciências",
        category: "Laboratórios",
      },
      {
        url: "https://images.unsplash.com/photo-1461896836934-ffe607ba6851?auto=format&fit=crop&w=1200&q=80",
        caption: "Desporto e bem-estar",
        category: "Desporto",
      },
      {
        url: "https://images.unsplash.com/photo-1521587760476-6c12a4b040da?auto=format&fit=crop&w=1200&q=80",
        caption: "Biblioteca",
        category: "Biblioteca",
      },
    ],
    testimonials: [
      {
        parent_name: "Carla Fernandes",
        student_grade: "6.ª Classe",
        quote:
          "A comunicação com a escola é excelente e o meu filho evoluiu muito em autonomia e notas.",
      },
      {
        parent_name: "João Baptista",
        student_grade: "10.ª Classe",
        quote: "Ambiente seguro, professores dedicados e uma oferta extracurricular rica.",
      },
    ],
    faq: [
      {
        question: "Como faço a pré-matrícula?",
        answer:
          "Pode pedir informações ou agendar uma visita neste site. A secretaria entra em contacto consigo.",
      },
      {
        question: "Quais os horários de funcionamento?",
        answer: "Segunda a sexta, das 07h00 às 17h30. Sábados sob marcação.",
      },
      {
        question: "Existe transporte escolar?",
        answer: "Sim, com giros em várias zonas. Consulte a secretaria para disponibilidade.",
      },
    ],
    contact_info: {
      phone: "+244 900 000 000",
      whatsapp: "+244900000000",
      email: "secretaria@exemplo.ao",
      address: "Rua da Educação, 120, Luanda",
      province: "Luanda",
      municipality: "Luanda",
      working_hours: "Seg–Sex 07h00–17h30",
      google_maps_embed_url: "",
    },
    social_links: {
      facebook: "https://facebook.com",
      instagram: "https://instagram.com",
      youtube: "",
      linkedin: "",
    },
    seo_meta: {
      title: `${schoolName} — Matrículas Abertas`,
      description: "Escola de excelência. Peça informações ou agende uma visita.",
      og_image_url: "",
    },
    auto_whatsapp_reply: true,
    whatsapp_welcome_template:
      "Olá {{parent_name}}! Obrigado pelo interesse. Em breve falamos sobre {{desired_grade}}.",
    custom_domain: null,
    domain_verified: false,
    domain_verification_data: null,
    domain_last_checked_at: null,
  };
}

export function buildDemoPayload(schoolName = "Colégio Horizonte"): SchoolWebsitePayload {
  const website = buildDemoWebsite(schoolName);
  return {
    website,
    school: {
      id: "demo",
      name: schoolName,
      logo_url: null,
      primary_color: website.primary_color,
      secondary_color: website.secondary_color,
      address: "Rua da Educação, 120, Luanda",
      nif: null,
    },
    offerings: [
      { id: "1", name: "Ensino Primário", type: "Básico", description: "1.ª à 6.ª classe" },
      { id: "2", name: "I Ciclo Secundário", type: "Médio", description: "7.ª à 9.ª classe" },
      { id: "3", name: "II Ciclo Secundário", type: "Avançado", description: "10.ª à 12.ª classe" },
    ],
    news: [
      {
        id: "n1",
        title: "Abertura das matrículas 2026/2027",
        event_date: "2026-01-15",
        description: "Já pode agendar visita e pedir informações.",
        location: "Secretaria",
      },
    ],
  };
}
