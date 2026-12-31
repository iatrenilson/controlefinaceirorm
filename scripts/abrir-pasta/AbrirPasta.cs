// Abre no Windows a pasta do cliente (2026-12-26, o usuário pediu um ícone de pasta no card do cliente).
// O site chama passarinho-pasta:?u=1&n=NOME (endereço registrado no Windows por instalar.ps1). O nome serve só para
// PROCURAR dentro de "Meu Drive\Clientes": nunca vira caminho nem comando, então outro site não consegue abrir mais nada.
// Também guarda o PDF recém-gerado (passarinho-pasta:?a=guardar&s=1&f=ARQUIVO.pdf&n=NOME): o site baixa o PDF em Downloads e
// o programa o leva para a pasta do cliente, em "Assinar" (s=1). Só mexe em PDF com esse nome baixado há menos de 3 minutos
// e nunca escreve por cima de outro arquivo.
// Chamado pela Passarinho no Chrome (chrome-extension://...), recebe o PDF da GRU pela entrada padrão e guarda direto na
// pasta do cliente, sem download nem janela (2026-12-27). Cliente sem pasta: fica em Downloads.
// 2026-12-30: também os documentos baixados no WhatsApp Web (tipo = "documento": PDF, foto, Word ou Excel).
// As pastas mudam de etapa (CR ENVIAR, CONCLUIDOS...), por isso a procura é feita na hora, a cada clique.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Win32;

class Pasta {
    public string Caminho, Nome, Etapa; public List<string> Palavras;
    public override string ToString() { return Nome + (Etapa == "" ? "" : "      (" + Etapa + ")"); }
}
class Achada { public Pasta P; public bool Certa; public int Pontos; }

static class Programa {
    // palavras que ele escreve na pasta e não são o nome da pessoa
    static readonly HashSet<string> Ruido = new HashSet<string>(("DE DA DO DOS DAS E CR CRAF GT PM DR AL ALUNO IAT K CTA INSTRUTOR VEREADOR DEPUTADO " +
        "AUTORIZACAO AURORIZACAO PROVA RENOVACAO").Split(' '));

    static string Limpo(string s) {
        s = Regex.Replace(s ?? "", @"\([^)]*\)", " ").Normalize(NormalizationForm.FormD);
        var b = new StringBuilder();
        foreach (char c in s) if (CharUnicodeInfo.GetUnicodeCategory(c) != UnicodeCategory.NonSpacingMark) b.Append(char.ToUpperInvariant(c));
        return b.ToString();
    }
    static List<string> Palavras(string s) {
        return Regex.Split(Limpo(s), "[^A-Z]+").Where(w => w != "" && !Ruido.Contains(w)).ToList();
    }
    // "5 ELIONEY - RUBEM - WESLEY": só a primeira parte é o cliente; o resto é quem indicou ou o serviço
    static List<string> PalavrasDaPasta(string nome) {
        return Palavras(Regex.Split(Regex.Replace(nome, @"^[\d.\s]+", ""), @"\s-|-\s|-$")[0]);
    }
    static int Distancia(string a, string b) {
        var d = new int[a.Length + 1, b.Length + 1];
        for (int i = 0; i <= a.Length; i++) d[i, 0] = i;
        for (int j = 0; j <= b.Length; j++) d[0, j] = j;
        for (int i = 1; i <= a.Length; i++) for (int j = 1; j <= b.Length; j++)
            d[i, j] = Math.Min(Math.Min(d[i - 1, j] + 1, d[i, j - 1] + 1), d[i - 1, j - 1] + (a[i - 1] == b[j - 1] ? 0 : 1));
        return d[a.Length, b.Length];
    }
    // aceita um erro de digitação (Luceia/Lucelia, Ayres/Aires), menos na primeira letra (Paulo e Saulo são pessoas diferentes)
    static bool Parecida(string a, string b) {
        if (a == b) return true;
        return a[0] == b[0] && Math.Min(a.Length, b.Length) >= 5 && Distancia(a, b) <= 1;
    }

    static string Raiz() {
        var teste = Environment.GetEnvironmentVariable("PASSARINHO_RAIZ"); // só nos testes
        if (teste != null) return teste;
        foreach (var letra in "GHIJKLMNOPQRSTUVWXYZDEF") foreach (var meio in new[] { "Meu Drive", "My Drive" }) {
            var p = letra + @":\" + meio + @"\Clientes";
            try { if (Directory.Exists(p)) return p; } catch { }
        }
        return null;
    }
    static void Juntar(string dir, string etapa, int nivel, List<Pasta> lista) {
        string[] subs; try { subs = Directory.GetDirectories(dir); } catch { return; }
        foreach (var s in subs) {
            var nome = Path.GetFileName(s);
            if (Regex.IsMatch(Limpo(nome), @"^(PARA )?ASSINAR|^DOCS? (PARA |TERC)|^DOCUMENTOS |^TERCEIRO|^LOGO$|^NOVA PASTA")) continue;
            lista.Add(new Pasta { Caminho = s, Nome = nome, Etapa = etapa, Palavras = PalavrasDaPasta(nome) });
            if (nivel < 3) Juntar(s, etapa == "" ? nome : etapa + " / " + nome, nivel + 1, lista);
        }
    }
    static List<Achada> Procurar(string cliente, bool unico, List<Pasta> todas) {
        var c = Palavras(cliente); var r = new List<Achada>();
        if (c.Count == 0) return r;
        foreach (var p in todas) {
            var w = p.Palavras;
            if (w.Count == 0 || !Parecida(w[0], c[0])) continue;
            int iguais = w.Count(x => c.Any(y => Parecida(x, y)));
            // tudo o que está escrito na pasta tem de estar no nome (ou o cadastro ter só parte do nome da pasta)
            // apelido na pasta ("PEDRO TATOO"): só se for o único cliente com esse primeiro nome, e sempre perguntando
            bool apelido = iguais < w.Count && !c.All(y => w.Any(x => Parecida(x, y)));
            if (apelido && !(unico && w[0] == c[0])) continue;
            r.Add(new Achada { P = p, Pontos = iguais * 10 + (w[0] == c[0] ? 1 : 0), Certa = !apelido && w[0] == c[0] && (iguais >= 2 || unico) });
        }
        // subpasta de uma pasta já achada não conta de novo
        r = r.Where(a => !r.Any(b => b != a && a.P.Caminho.StartsWith(b.P.Caminho + "\\"))).ToList();
        return r.OrderByDescending(a => a.Pontos).ThenBy(a => a.P.Etapa).ToList();
    }

    static string ArqLembradas { get { return Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "lembradas.txt"); } }
    static string Chave(string cliente) { return string.Join(" ", Palavras(cliente)); }
    static Pasta Lembrada(string cliente, List<Pasta> todas) {
        try {
            foreach (var l in File.ReadAllLines(ArqLembradas, Encoding.UTF8).Reverse()) {
                var t = l.Split('\t');
                if (t.Length == 2 && t[0] == Chave(cliente)) { var a = todas.Where(p => p.Nome == t[1]).ToList(); return a.Count == 1 ? a[0] : null; }
            }
        } catch { }
        return null;
    }
    static void Abrir(string caminho) { Process.Start("explorer.exe", "\"" + caminho + "\""); }

    static string Downloads() {
        return Environment.GetEnvironmentVariable("PASSARINHO_DOWNLOADS") // só nos testes
            ?? Registry.GetValue(@"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders", "{374DE290-123F-4565-9164-39C4925E467B}", null) as string
            ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Downloads");
    }
    static byte[] Ler(Stream s, int n) {
        var b = new byte[n]; int i = 0, k;
        while (i < n && (k = s.Read(b, i, n - i)) > 0) i += k;
        if (i < n) throw new Exception("mensagem incompleta");
        return b;
    }
    // Mensagem do Chrome: 4 bytes com o tamanho + JSON { nome, unico, arquivo, pdf }; a resposta vai do mesmo jeito
    static Dictionary<string, object> DaPassarinho() {
        var js = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
        var ent = Console.OpenStandardInput();
        int n = BitConverter.ToInt32(Ler(ent, 4), 0);
        if (n <= 0 || n > 40000000) throw new Exception("tamanho inválido");
        var m = js.Deserialize<Dictionary<string, object>>(Encoding.UTF8.GetString(Ler(ent, n)));
        if (m.ContainsKey("ping")) return new Dictionary<string, object> { { "ok", true }, { "versao", 4 } };
        // nomes das pastas, para reconhecer também o cliente que não está no cadastro (2026-12-30)
        if (m.ContainsKey("pastas")) {
            var r0 = Raiz(); var l0 = new List<Pasta>(); if (r0 != null) Juntar(r0, "", 1, l0);
            return new Dictionary<string, object> { { "ok", true }, { "pastas", l0.Where(p => p.Palavras.Count > 0).Take(3000).Select(p => new Dictionary<string, object> {
                { "nome", string.Join(" ", p.Palavras) }, { "pasta", p.Caminho.Substring(r0.Length + 1) } }).ToList() } };
        }
        bool documento = m.ContainsKey("tipo") && (string)m["tipo"] == "documento";
        var cliente = Regex.Replace(((string)m["nome"]).Normalize(), @"[^\p{L}\p{N} .'()-]", " ").Trim();
        var arquivo = (string)m["arquivo"]; var pdf = Convert.FromBase64String((string)m["pdf"]);
        if (documento && m.ContainsKey("pagina")) pdf = PaginaEmPdf(pdf);
        if (cliente == "" || cliente.Length > 120 || !(documento ? DocumentoBom(arquivo, pdf) : Regex.IsMatch(arquivo, @"^GRU-[\w-]{1,60}\.pdf$", RegexOptions.IgnoreCase) && Encoding.ASCII.GetString(pdf, 0, 4) == "%PDF")) throw new Exception("arquivo inválido");
        var raiz = Raiz(); string pasta = null, onde = "semPasta";
        if (raiz != null) {
            var todas = new List<Pasta>(); Juntar(raiz, "", 1, todas);
            bool unico = (bool)m["unico"]; var lem = Lembrada(cliente, todas);
            var achadas = Procurar(cliente, unico, todas);
            // pasta já escolhida pela lista acima: só vale se for uma das que existem em Clientes
            var pedida = m.ContainsKey("pasta") ? m["pasta"] as string : null; var exata = string.IsNullOrEmpty(pedida) ? null : todas.FirstOrDefault(p => p.Caminho.Substring(raiz.Length + 1) == pedida);
            if (exata != null) pasta = exata.Caminho;
            else if (lem != null) pasta = lem.Caminho;
            else if (achadas.Count == 1 && achadas[0].Certa) pasta = achadas[0].P.Caminho;
            else if (achadas.Count > 0) { onde = "downloads"; Escolher(cliente, achadas, todas, raiz, true, p => pasta = p); } // dúvida: a pessoa escolhe
        }
        var destino = Gravar(pdf, arquivo, pasta ?? Downloads());
        return new Dictionary<string, object> { { "ok", true }, { "onde", pasta != null ? "pasta" : onde }, { "arquivo", Path.GetFileName(destino) },
            { "pasta", pasta != null ? Path.GetDirectoryName(destino).Substring(raiz.Length + 1).Replace("\\", " › ") : "" } };
    }
    // Certidão que é só uma página (TJAM): o Chrome (ou o Edge) do próprio computador imprime em PDF, sem abrir janela. A
    // página chega sem programa nenhum e com tudo dentro; não vai na internet (ver certidao-ponte.js)
    static byte[] PaginaEmPdf(byte[] html) {
        var pf = new[] { Environment.GetEnvironmentVariable("ProgramW6432"), Environment.GetEnvironmentVariable("ProgramFiles(x86)"), Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData) };
        var exe = new[] { @"Google\Chrome\Application\chrome.exe", @"Microsoft\Edge\Application\msedge.exe" }.SelectMany(r => pf.Where(p => !string.IsNullOrEmpty(p)).Select(p => Path.Combine(p, r))).FirstOrDefault(File.Exists);
        if (exe == null) throw new Exception("sem navegador para gerar o PDF");
        if (Regex.IsMatch(Encoding.UTF8.GetString(html), @"<(script|iframe|object|embed)\b", RegexOptions.IgnoreCase)) throw new Exception("página inválida");
        var dir = Path.Combine(Path.GetTempPath(), "passarinho-" + Guid.NewGuid().ToString("N")); Directory.CreateDirectory(dir);
        try {
            var ent = Path.Combine(dir, "pagina.html"); var sai = Path.Combine(dir, "pagina.pdf"); File.WriteAllBytes(ent, html);
            var p = Process.Start(new ProcessStartInfo(exe, "--headless=new --disable-gpu --no-first-run --disable-extensions --no-pdf-header-footer --user-data-dir=\"" + Path.Combine(dir, "perfil") + "\" --print-to-pdf=\"" + sai + "\" \"" + new Uri(ent).AbsoluteUri + "\"") { UseShellExecute = false, CreateNoWindow = true });
            if (!p.WaitForExit(40000)) { try { p.Kill(); } catch { } throw new Exception("o PDF demorou demais"); }
            return File.ReadAllBytes(sai);
        } finally { for (int i = 0; i < 5; i++) try { Directory.Delete(dir, true); break; } catch { Thread.Sleep(300); } }
    }
    // só documento e foto, e o conteúdo tem de combinar com o final do nome (nada de programa)
    static bool DocumentoBom(string arquivo, byte[] b) {
        var m = Regex.Match(arquivo, @"^[\p{L}\p{N}(][^\\/:*?""<>|\x00-\x1f]{0,150}\.(pdf|jpe?g|png|webp|docx?|xlsx?)$", RegexOptions.IgnoreCase);
        if (!m.Success || b.Length < 12) return false;
        switch (m.Groups[1].Value.ToLowerInvariant()) {
            case "pdf": return Encoding.ASCII.GetString(b, 0, 4) == "%PDF";
            case "jpg": case "jpeg": return b[0] == 0xFF && b[1] == 0xD8;
            case "png": return b[0] == 0x89 && b[1] == 0x50;
            case "webp": return Encoding.ASCII.GetString(b, 0, 4) == "RIFF";
            case "docx": case "xlsx": return b[0] == 0x50 && b[1] == 0x4B;
            default: return b[0] == 0xD0 && b[1] == 0xCF; // doc e xls antigos
        }
    }
    // nunca escreve por cima; se o mesmo arquivo já está lá, não faz outra cópia
    static string Gravar(byte[] pdf, string arquivo, string pasta) {
        var baseNome = Path.GetFileNameWithoutExtension(arquivo); var fim = Path.GetExtension(arquivo); var destino = Path.Combine(pasta, baseNome + fim);
        for (int i = 2; File.Exists(destino); i++) {
            if (new FileInfo(destino).Length == pdf.Length && File.ReadAllBytes(destino).SequenceEqual(pdf)) return destino;
            destino = Path.Combine(pasta, baseNome + " (" + i + ")" + fim);
        }
        using (var f = new FileStream(destino, FileMode.CreateNew)) f.Write(pdf, 0, pdf.Length);
        return destino;
    }
    static void Responder(Dictionary<string, object> r) {
        var b = Encoding.UTF8.GetBytes(new JavaScriptSerializer().Serialize(r)); var s = Console.OpenStandardOutput();
        s.Write(BitConverter.GetBytes(b.Length), 0, 4); s.Write(b, 0, b.Length); s.Flush();
    }

    // PDF que o navegador acabou de baixar (ele pode pôr " (1)" no nome)
    static string EsperarPdf(string arquivo) {
        var dir = Downloads();
        var re = new Regex("^" + Regex.Escape(Path.GetFileNameWithoutExtension(arquivo)) + @"( ?\(\d+\))?\.pdf$", RegexOptions.IgnoreCase);
        for (int i = 0; i < 60; i++) {
            try {
                var a = new DirectoryInfo(dir).GetFiles("*.pdf").Where(x => re.IsMatch(x.Name.Normalize()) && x.Length > 0 && DateTime.UtcNow - x.LastWriteTimeUtc < TimeSpan.FromMinutes(3))
                    .OrderByDescending(x => x.LastWriteTimeUtc).FirstOrDefault();
                if (a != null) { using (var f = File.Open(a.FullName, FileMode.Open, FileAccess.Read, FileShare.None)) { var b = new byte[4]; if (f.Read(b, 0, 4) == 4 && Encoding.ASCII.GetString(b) == "%PDF") return a.FullName; } }
            } catch (IOException) { } // ainda baixando
            Thread.Sleep(500);
        }
        return null;
    }
    static string Guardar(string pdf, string arquivo, string pasta, bool assinar) {
        if (assinar) {
            var ja = Directory.GetDirectories(pasta).Where(d => Regex.IsMatch(Limpo(Path.GetFileName(d)), @"^(DOCS? )?(PARA )?ASSINAR$")).OrderBy(d => d.Length).FirstOrDefault();
            pasta = ja ?? Path.Combine(pasta, "Assinar");
            Directory.CreateDirectory(pasta);
        }
        var baseNome = Path.GetFileNameWithoutExtension(arquivo); var destino = Path.Combine(pasta, baseNome + ".pdf");
        for (int i = 2; File.Exists(destino); i++) destino = Path.Combine(pasta, baseNome + " (" + i + ").pdf");
        File.Copy(pdf, destino, false);
        if (new FileInfo(destino).Length == new FileInfo(pdf).Length) try { File.Delete(pdf); } catch { }
        return destino;
    }
    class Aviso : Form { protected override bool ShowWithoutActivation { get { return true; } } }
    // aviso no canto da tela por alguns segundos; clicar nele abre a pasta com o PDF marcado
    static void Avisar(string destino, string raiz) {
        if (Environment.GetEnvironmentVariable("PASSARINHO_DOWNLOADS") != null) return;
        var f = new Aviso { FormBorderStyle = FormBorderStyle.None, ShowInTaskbar = false, TopMost = true, StartPosition = FormStartPosition.Manual, ClientSize = new Size(430, 86), BackColor = Color.FromArgb(24, 22, 20) };
        var tela = Screen.PrimaryScreen.WorkingArea; f.Location = new Point(tela.Left + 16, tela.Bottom - f.Height - 16);
        var t = new Label { Text = "PDF guardado na pasta do cliente  (clique para abrir)", ForeColor = Color.FromArgb(234, 179, 40), Font = new Font("Segoe UI", 10, FontStyle.Bold), Location = new Point(12, 9), Size = new Size(410, 22) };
        var l = new Label { Text = Path.GetDirectoryName(destino).Substring(raiz.Length + 1).Replace("\\", "  ›  "), ForeColor = Color.White, Font = new Font("Segoe UI", 9), Location = new Point(12, 33), Size = new Size(410, 46) };
        f.Controls.Add(t); f.Controls.Add(l);
        EventHandler abrir = (s, e) => { Process.Start("explorer.exe", "/select,\"" + destino + "\""); f.Close(); };
        f.Click += abrir; t.Click += abrir; l.Click += abrir;
        var r = new System.Windows.Forms.Timer { Interval = 9000 }; r.Tick += (s, e) => f.Close(); r.Start();
        Application.Run(f);
    }

    // usar: o que fazer com a pasta escolhida. Devolve false se a pessoa fechou sem escolher
    static bool Escolher(string cliente, List<Achada> achadas, List<Pasta> todas, string raiz, bool guardar, Action<string> usar) {
        bool escolheu = false;
        var f = new Form { Text = "Pasta do cliente", ClientSize = new Size(560, 400), StartPosition = FormStartPosition.CenterScreen, TopMost = true,
            Font = new Font("Segoe UI", 10), MinimizeBox = false, MaximizeBox = false, FormBorderStyle = FormBorderStyle.FixedDialog, KeyPreview = true };
        var t = new Label { Text = achadas.Count > 0 ? (guardar ? "Guardar o arquivo em qual pasta de " : "Qual é a pasta de ") + cliente + "?" : "Não achei a pasta de " + cliente + (guardar ? ". Onde guardo o PDF?" : ". Escolha na lista:"),
            Location = new Point(14, 12), Size = new Size(532, 42), Font = new Font("Segoe UI", 10, FontStyle.Bold) };
        var lb = new Label { Text = "Procurar outra:", Location = new Point(14, 62), AutoSize = true };
        var busca = new TextBox { Location = new Point(125, 59), Width = 421 };
        var lista = new ListBox { Location = new Point(14, 92), Size = new Size(532, 224), HorizontalScrollbar = true };
        var lembrar = new CheckBox { Text = "Usar sempre esta pasta para este cliente", Location = new Point(14, 324), AutoSize = true, Checked = achadas.Count == 0 };
        var abrir = new Button { Text = guardar ? "Guardar" : "Abrir", Location = new Point(436, 356), Size = new Size(110, 32) };
        var geral = new Button { Text = "Abrir a pasta Clientes", Location = new Point(14, 356), Size = new Size(190, 32), Visible = !guardar };
        Action encher = () => {
            var q = Limpo(busca.Text).Trim();
            lista.BeginUpdate(); lista.Items.Clear();
            var itens = q != "" ? todas.Where(p => Limpo(p.Nome).Contains(q)) : achadas.Count > 0 ? achadas.Select(a => a.P) : todas.OrderBy(p => Regex.Replace(Limpo(p.Nome), @"^[\d.\s]+", ""));
            foreach (var p in itens) lista.Items.Add(p);
            if (lista.Items.Count > 0) lista.SelectedIndex = 0;
            lista.EndUpdate();
        };
        Action ir = () => {
            var p = lista.SelectedItem as Pasta; if (p == null) return;
            if (lembrar.Checked) try { File.AppendAllText(ArqLembradas, Chave(cliente) + "\t" + p.Nome + "\r\n", Encoding.UTF8); } catch { }
            escolheu = true; f.Close(); usar(p.Caminho);
        };
        busca.TextChanged += (s, e) => encher();
        abrir.Click += (s, e) => ir(); lista.DoubleClick += (s, e) => ir();
        geral.Click += (s, e) => { escolheu = true; Abrir(raiz); f.Close(); };
        f.KeyDown += (s, e) => { if (e.KeyCode == Keys.Escape) f.Close(); };
        f.AcceptButton = abrir;
        f.Controls.AddRange(new Control[] { t, lb, busca, lista, lembrar, abrir, geral });
        f.Shown += (s, e) => { f.Activate(); if (achadas.Count > 0) lista.Focus(); else busca.Focus(); };
        encher();
        if (Environment.GetEnvironmentVariable("PASSARINHO_FOTO") != null) { // teste: salva a imagem da janela, sem mostrar
            f.StartPosition = FormStartPosition.Manual; f.Location = new Point(-3000, -3000); f.Show(); Application.DoEvents();
            var b = new Bitmap(f.Width, f.Height); f.DrawToBitmap(b, new Rectangle(0, 0, f.Width, f.Height)); b.Save(Environment.GetEnvironmentVariable("PASSARINHO_FOTO")); return true;
        }
        Application.Run(f);
        return escolheu;
    }
    static string Campo(string url, string nome) {
        var m = Regex.Match(url, "[?&]" + nome + "=([^&]*)");
        return m.Success ? Uri.UnescapeDataString(m.Groups[1].Value.Replace("+", " ")).Normalize() : "";
    }

    [STAThread]
    static void Main(string[] args) {
        Application.EnableVisualStyles();
        // o Chrome manda o endereço da extensão; o Firefox, o arquivo de registro e o id dela (2026-12-31)
        if (args.Length > 0 && args[0].StartsWith("chrome-extension://") || args.Length > 1 && args[1] == "passarinho-cac@rwinvestimentos.com.br") {
            Dictionary<string, object> r;
            try { r = DaPassarinho(); } catch (Exception e) { r = new Dictionary<string, object> { { "ok", false }, { "erro", e.Message } }; }
            Responder(r); return;
        }
        try {
            var raiz = Raiz();
            if (raiz == null) { MessageBox.Show("Não achei a pasta \"Meu Drive\\Clientes\". Confira se o Google Drive está aberto neste computador.", "Pasta do cliente"); return; }
            var todas = new List<Pasta>(); Juntar(raiz, "", 1, todas);
            if (args.Length == 3 && args[0] == "--teste") { // lista de "0|1<tab>nome" -> o que faria com cada um, sem abrir nada
                File.WriteAllLines(args[2], File.ReadAllLines(args[1], Encoding.UTF8).Select(l => {
                    var x = l.Split('\t'); var a = Procurar(x[1], x[0] == "1", todas);
                    return (a.Count == 1 && a[0].Certa ? "ABRE " : a.Count > 0 ? "LISTA" : "NADA ") + " " + x[1] + " => " + string.Join(" ## ", a.Select(y => y.P.Etapa + "/" + y.P.Nome));
                }), Encoding.UTF8);
                return;
            }
            var url = args.Length > 0 ? args[0] : "";
            var cliente = Campo(url, "n");
            cliente = Regex.Replace(cliente, @"[^\p{L}\p{N} .'()-]", " ").Trim();
            if (cliente.Length > 120) cliente = cliente.Substring(0, 120);
            bool guardar = Campo(url, "a") == "guardar";
            Action<string> usar = Abrir;
            if (guardar) {
                var arquivo = Campo(url, "f");
                if (cliente == "" || arquivo.Length > 180 || !Regex.IsMatch(arquivo, @"^[\p{L}\p{N}][^\\/:*?""<>|\x00-\x1f]*\.pdf$", RegexOptions.IgnoreCase)) return;
                var pdf = EsperarPdf(arquivo);
                if (pdf == null) { MessageBox.Show("Não encontrei em Downloads o PDF \"" + arquivo + "\". Ele não foi levado para a pasta do cliente.", "Pasta do cliente"); return; }
                bool assinar = Campo(url, "s") == "1";
                usar = pasta => Avisar(Guardar(pdf, arquivo, pasta, assinar), raiz);
            }
            if (cliente == "") { Abrir(raiz); return; }
            var lem = Lembrada(cliente, todas);
            if (lem != null) { usar(lem.Caminho); return; }
            var achadas = Procurar(cliente, Regex.IsMatch(url, @"[?&]u=1(&|$)"), todas);
            if (achadas.Count == 1 && achadas[0].Certa) usar(achadas[0].P.Caminho);
            else if (!Escolher(cliente, achadas, todas, raiz, guardar, usar) && guardar) MessageBox.Show("O PDF ficou na pasta Downloads.", "Pasta do cliente");
        } catch (Exception e) { MessageBox.Show("Não consegui usar a pasta do cliente: " + e.Message, "Pasta do cliente"); }
    }
}
