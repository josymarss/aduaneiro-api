/**
 * Catálogo de mercadorias comuns com o código do Sistema Harmonizado 2022 (6 dígitos)
 * e as palavras usadas no dia-a-dia em Angola para as descrever.
 *
 * Formato: codigo | descrição | unidade | sinónimos
 *  - Códigos de 8 dígitos: linhas nacionais presentes nas tabelas legais em data/.
 *  - Códigos de 6 dígitos: nomenclatura internacional; o desdobramento nacional e a taxa
 *    têm de ser confirmados na Pauta oficial. NÃO se inventam taxas.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const texto = `
1806.32|Chocolate em tabletes, barras ou paus, não recheado|Kg|chocolate,tablete chocolate
1902.19|Massas alimentícias não cozidas, sem ovos|Kg|massa,esparguete,macarrao,massa alimenticia
1905.31|Bolachas e biscoitos adicionados de edulcorantes|Kg|bolacha,biscoito
1901.10|Preparações para alimentação de lactentes e crianças|Kg|leite infantil,papa infantil,formula infantil
2002.90|Tomates preparados ou conservados (concentrado de tomate)|Kg|massa tomate,concentrado tomate,polpa tomate
2009.89|Sumos (sucos) de fruta|L|sumo,suco
2103.20|Ketchup e outros molhos de tomate|Kg|ketchup,molho tomate
2104.10|Preparações para caldos e sopas|Kg|caldo,caldo galinha,sopa
2106.90|Preparações alimentícias não especificadas|Kg|suplemento alimentar,preparacao alimenticia
2201.10|Águas minerais e águas gaseificadas|L|agua mineral,agua engarrafada
2202.10.00|Refrigerantes e águas adicionadas de açúcar|L|refrigerante,gasosa,refresco
2203.00.00|Cervejas de malte|L|cerveja
2204.21.00|Vinhos em recipientes até 2 L|L|vinho,garrafa vinho
2204.10.10|Champanhe|L|champanhe
2208.30.00|Uísques|L|uisque,whisky
2208.50.00|Gin e genebra|L|gin
2208.60.00|Vodca|L|vodca,vodka
2309.90|Preparações para alimentação de animais|Kg|racao,racao animal
2402.20.00|Cigarros que contenham tabaco|U|cigarro,tabaco
2501.00|Sal|Kg|sal,sal cozinha
2523.29|Cimento Portland, excepto branco|Kg|cimento,saco cimento
2710.12.12|Gasolinas|L|gasolina
2710.12.14|Gasóleo|L|gasoleo,diesel
2710.19.23|Óleos lubrificantes|L|lubrificante,oleo motor
2711.13.00|Butano liquefeito|Kg|gas butano,butano
2828.90|Hipocloritos (lixívia)|Kg|lixivia,hipoclorito
3002.41|Vacinas para medicina humana|Kg|vacina
3004.20|Medicamentos com antibióticos, para venda a retalho|Kg|antibiotico,amoxicilina
3004.90|Outros medicamentos, para venda a retalho|Kg|medicamento,farmaco,comprimido,paracetamol
3005.90|Pastas, gazes, ataduras e pensos|Kg|gaze,atadura,penso,curativo
3102.10|Ureia|Kg|ureia
3105.20|Adubos com azoto, fósforo e potássio (NPK)|Kg|adubo,fertilizante,npk
3208.90|Tintas e vernizes em meio não aquoso|Kg|verniz,tinta esmalte
3209.10|Tintas à base de polímeros acrílicos, em meio aquoso|Kg|tinta,tinta parede,tinta acrilica
3303.00|Perfumes e águas-de-colónia|Kg|perfume,colonia
3304.99|Produtos de beleza e cuidados da pele|Kg|cosmetico,creme pele,maquilhagem,creme corporal
3305.10|Champôs|Kg|champo,shampoo
3305.90|Outras preparações capilares|Kg|creme cabelo,desfrisante
3306.10|Dentífricos|Kg|pasta dentes,dentifrico
3401.11|Sabões de toucador|Kg|sabonete,sabao toucador
3401.19|Outros sabões|Kg|sabao
3402.50|Preparações para lavagem acondicionadas para retalho|Kg|detergente,detergente roupa
3808.91|Insecticidas|Kg|insecticida,inseticida
3808.94|Desinfectantes|Kg|desinfectante,alcool gel
3917.23|Tubos rígidos de polímeros de cloreto de vinilo (PVC)|Kg|tubo pvc,tubagem pvc
3923.30|Garrafões, garrafas e frascos de plástico|Kg|garrafa plastico,embalagem plastica
3924.10|Serviços de mesa e artigos de cozinha, de plástico|Kg|loica plastico,recipiente plastico
3926.90.90|Outras obras de plástico (palhinhas)|Kg|palhinha
4011.10|Pneus novos para automóveis de passageiros|U|pneu,pneu carro,pneu automovel
4011.20|Pneus novos para autocarros ou camiões|U|pneu camiao,pneu autocarro
4012.20.00|Pneumáticos usados|U|pneu usado
4015.12|Luvas de borracha para usos médicos|Kg|luva medica,luva cirurgica,luva latex
4202.12|Malas e maletas com superfície de plástico ou têxtil|U|mala viagem,mala
4202.92|Mochilas e sacos com superfície de plástico ou têxtil|U|mochila
4407.11|Madeira serrada, de pinho|m3|madeira serrada,madeira pinho
4412.33|Madeira contraplacada|m3|contraplacado
4802.56|Papel para escrita e impressão, em folhas (A4)|Kg|papel a4,resma,resma papel,papel impressao
4818.10|Papel higiénico|Kg|papel higienico
4820.20|Cadernos|Kg|caderno,caderno escolar
4901.99|Livros, brochuras e impressos semelhantes|Kg|livro,manual escolar
5208.52|Tecidos de algodão estampados|m2|tecido algodao,pano,samakaka
6109.10|T-shirts e camisolas interiores, de malha, de algodão|U|t-shirt,tshirt,camisola algodao
6203.42|Calças de algodão, para homem|U|calca homem,calca jeans,jeans
6204.42|Vestidos de algodão|U|vestido
6205.20|Camisas de algodão, para homem|U|camisa
6309.00|Artigos de vestuário usados (fardo)|Kg|roupa usada,fardo,fardo roupa
6403.99|Outro calçado com parte superior de couro|par|sapato couro,calcado couro
6404.11|Calçado para desporto com parte superior têxtil|par|tenis,sapatilha,calcado desporto
6402.99|Outro calçado de borracha ou plástico|par|chinelo,calcado plastico
6907.21|Ladrilhos de cerâmica|m2|azulejo,mosaico,ladrilho,ceramica
6910.10|Sanitários de porcelana|U|sanita,lavatorio,louca sanitaria
6911.10|Louça de mesa de porcelana|Kg|louca,loica,prato porcelana
7010.90|Garrafas e frascos de vidro|Kg|garrafa vidro,frasco vidro
7113.19.00|Artigos de joalharia de metais preciosos|g|joia,ouro,colar ouro,anel ouro
7210.41|Chapas de ferro ou aço, onduladas, galvanizadas|Kg|chapa zinco,chapa ondulada,chapa galvanizada
7214.20|Barras de ferro ou aço para betão (varão nervurado)|Kg|varao,varao ferro,ferro construcao,vergalhao
7216.33|Perfis em H de ferro ou aço|Kg|perfil aco,viga aco
7306.30|Tubos soldados de ferro ou aço|Kg|tubo aco,tubo ferro
7308.90|Construções e suas partes, de ferro ou aço|Kg|estrutura metalica,andaime
7317.00|Pregos e tachas, de ferro ou aço|Kg|prego
7318.15|Parafusos, de ferro ou aço|Kg|parafuso
7321.11|Fogões a gás|U|fogao,fogao gas
7323.93|Artigos de uso doméstico, de aço inoxidável|Kg|panela,panela inox
7326.90|Outras obras de ferro ou aço|Kg|obra ferro,obra aco
7604.21|Perfis ocos de ligas de alumínio|Kg|perfil aluminio,aluminio
8201.30|Enxadas, picaretas e ferramentas semelhantes|Kg|enxada,picareta
8211.92|Facas de lâmina fixa|U|faca
8301.10|Cadeados|Kg|cadeado
8407.34|Motores de explosão, de cilindrada superior a 1000 cm3|U|motor automovel,motor gasolina
8413.70|Bombas centrífugas para líquidos|U|bomba agua,bomba centrifuga,bomba industrial,electrobomba
8414.51|Ventoinhas e ventiladores até 125 W|U|ventoinha,ventilador
8415.10|Aparelhos de ar condicionado, de parede ou split|U|ar condicionado,split
8418.10|Combinações de frigorífico e congelador|U|frigorifico,geleira,combinado
8418.30|Arcas congeladoras horizontais|U|arca,arca congeladora,arca frigorifica
8421.21|Aparelhos para filtrar ou depurar água|U|filtro agua,purificador agua
8421.23|Filtros de óleo para motores|U|filtro oleo
8429.52|Escavadoras com superestrutura rotativa de 360 graus|U|escavadora,retroescavadora,giratoria
8432.10|Charruas (arados)|U|charrua,arado
8433.51|Ceifeiras-debulhadoras|U|ceifeira
8443.31|Impressoras multifunções|U|impressora,impressora multifuncoes
8450.11|Máquinas de lavar roupa automáticas até 10 kg|U|maquina lavar,maquina lavar roupa
8452.10|Máquinas de costura domésticas|U|maquina costura
8471.30|Máquinas portáteis para processamento de dados, até 10 kg|U|computador portatil,laptop,portatil,notebook,tablet
8471.41|Outras máquinas automáticas para processamento de dados|U|computador,desktop,computador mesa
8471.49|Outras máquinas de processamento de dados, em forma de sistemas|U|servidor
8471.60|Unidades de entrada ou de saída|U|teclado,rato computador
8471.70|Unidades de memória|U|disco rigido,disco externo,ssd
8474.31|Betoneiras|U|betoneira
8479.89|Máquinas e aparelhos mecânicos com função própria|U|maquina industrial
8481.80|Torneiras e válvulas|Kg|torneira,valvula
8501.40|Motores de corrente alternada, monofásicos|U|motor electrico
8541.43|Células fotovoltaicas montadas em módulos ou painéis|U|painel solar,placa solar,modulo fotovoltaico
8502.11|Grupos electrogéneos diesel até 75 kVA|U|gerador,gerador diesel,grupo electrogeneo
8502.13|Grupos electrogéneos diesel superiores a 375 kVA|U|gerador industrial
8504.40|Conversores estáticos (inversores, carregadores, UPS)|U|inversor,carregador,ups
8507.10|Acumuladores de chumbo para arranque de motores|U|bateria carro,bateria automovel
8507.60|Acumuladores de iões de lítio|U|bateria litio
8509.40|Trituradores e misturadores de alimentos|U|liquidificador,batedeira
8516.50|Fornos de microondas|U|microondas
8516.40|Ferros eléctricos de passar|U|ferro engomar
8517.13|Telefones inteligentes (smartphones)|U|telemovel,smartphone,telefone,iphone,samsung galaxy
8517.62|Aparelhos para recepção, conversão e transmissão de dados|U|router,modem,switch rede,roteador
8518.22|Altifalantes múltiplos na mesma caixa|U|coluna som,altifalante
8518.30|Auscultadores e auriculares|U|auscultador,auricular,fone ouvido
8525.89|Câmaras de televisão, digitais e de vídeo|U|camara vigilancia,camara video,cctv
8526.92|Aparelhos de radiotelecomando|U|radiotelecomando
8528.52|Monitores para ligação a computador|U|monitor
8528.72|Aparelhos receptores de televisão, a cores|U|televisor,televisao,tv,smart tv
8536.50|Interruptores e comutadores|Kg|interruptor
8539.52|Lâmpadas de diodos emissores de luz (LED)|U|lampada,lampada led
8544.49|Condutores eléctricos até 1000 V|Kg|cabo electrico,fio electrico,cabo eletrico
8701.93|Tractores, de 37 kW a 75 kW|U|tractor,tractor agricola,trator
8702.10|Veículos para dez pessoas ou mais, com motor diesel|U|autocarro,mini autocarro,hiace
8703.22|Automóveis a gasolina, de 1000 cm3 a 1500 cm3|U|carro,automovel,viatura,viatura ligeira
8703.23|Automóveis a gasolina, de 1500 cm3 a 3000 cm3|U|suv,jipe,viatura gasolina
8703.24.49|Automóveis a gasolina acima de 3000 cm3, novos|U|land cruiser,viatura luxo
8703.24.59|Automóveis a gasolina acima de 3000 cm3, usados|U|viatura luxo usada
8703.80|Automóveis unicamente eléctricos|U|carro electrico,veiculo electrico
8704.21.10|Pick-ups e furgões a diesel até 5 t e 5000 cm3, novos|U|pickup,carrinha,hilux
8704.21.15|Pick-ups e furgões a diesel até 5 t e 5000 cm3, usados|U|pickup usada,carrinha usada
8704.22|Camiões a diesel de 5 t a 20 t|U|camiao
8708.30|Travões e servo-freios; suas partes|Kg|travao,pastilha travao
8708.80|Sistemas de suspensão e suas partes|Kg|amortecedor
8708.99|Outras partes e acessórios de veículos automóveis|Kg|peca automovel,peca carro,acessorio automovel,peca viatura
8711.20|Motociclos de 50 cm3 a 250 cm3|U|motorizada,mota,motociclo
8712.00|Bicicletas sem motor|U|bicicleta
8714.10|Partes de motociclos|Kg|peca mota
8716.39|Reboques e semi-reboques para mercadorias|U|reboque,semi reboque
8806.22|Drones, de 250 g a 7 kg|U|drone
9018.12|Aparelhos de ecografia|U|ecografo
9018.90|Outros instrumentos e aparelhos para medicina|U|equipamento medico,equipamento hospitalar,instrumento cirurgico
9018.31|Seringas|U|seringa
9027.89|Instrumentos para análises físicas ou químicas|U|equipamento laboratorio
9102.11|Relógios de pulso|U|relogio
9303.20.00|Espingardas de caça com cano liso|U|arma,espingarda
9401.61|Assentos estofados com armação de madeira|U|sofa
9402.90|Mobiliário para medicina|U|cama hospitalar,marquesa
9403.30|Móveis de madeira para escritório|U|secretaria,mobiliario escritorio
9403.50|Móveis de madeira para quartos de dormir|U|cama,roupeiro
9403.70|Móveis de plástico|U|cadeira plastica,mesa plastica
9404.21|Colchões de borracha ou plástico alveolares|U|colchao
9405.42|Aparelhos de iluminação LED|U|holofote,projector led
9503.00|Brinquedos|U|brinquedo
9504.50|Consolas de videojogos|U|consola,playstation
9506.62|Bolas insufláveis|U|bola futebol,bola
9608.10|Canetas esferográficas|U|caneta,esferografica
9619.00|Fraldas e pensos higiénicos|Kg|fralda,penso higienico
`;

/** Sinónimos correntes para linhas nacionais dos capítulos 1 a 17 (Pauta oficial). */
const sinonimos: Record<string, string> = {
  "1006.30.00": "arroz,arroz agulha,arroz branco,saco arroz",
  "1005.90.00": "milho",
  "1101.00.19": "farinha trigo",
  "1102.20.90": "fuba,fuba milho,farinha milho",
  "0207.14.10": "frango desossado",
  "0207.14.60": "coxa frango,frango,frango congelado,perna frango",
  "0303.55.00": "carapau,peixe carapau,peixe congelado",
  "0402.21.10": "leite po,leite em po",
  "1507.90.90": "oleo soja,oleo alimentar,oleo vegetal",
  "1701.99.10": "acucar,acucar branco,acucar refinado",
  "0713.33.00": "feijao",
  "0901.21.00": "cafe torrado,cafe",
  "0902.30.00": "cha,cha preto",
  "1509.20.00": "azeite,azeite oliveira",
  "1604.13.00": "sardinha,sardinha lata,conserva sardinha",
  "1604.14.00": "atum,atum lata",
  "1704.90.10": "rebucado",
  "0703.10.00": "cebola",
  "0701.90.00": "batata",
  "0407.21.00": "ovo",
};

const itens = texto
  .trim()
  .split("\n")
  .map((l) => {
    const [codigo, descricao, unidade, s] = l.split("|");
    return { codigo, descricao, unidade, sinonimos: s.split(",") };
  });
const repetidos = itens.filter((a, i) => itens.findIndex((b) => b.codigo === a.codigo) !== i);
if (repetidos.length) throw new Error(`Códigos repetidos: ${repetidos.map((r) => r.codigo).join(", ")}`);

const destino = join(import.meta.dirname, "..", "data", "catalogo.json");
writeFileSync(destino, JSON.stringify({ itens, sinonimosPauta: sinonimos }, null, 1));
console.log(`${itens.length} mercadorias no catálogo`);
