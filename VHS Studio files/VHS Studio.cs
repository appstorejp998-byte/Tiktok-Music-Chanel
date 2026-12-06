using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Collections.Generic;
using System.Windows.Forms;

sealed class Studio : Form
{
    readonly string root = AppDomain.CurrentDomain.BaseDirectory;
    readonly Color ink = Color.FromArgb(238, 242, 248);
    readonly Color muted = Color.FromArgb(157, 167, 184);
    readonly Color surface = Color.FromArgb(23, 28, 36);
    readonly Color field = Color.FromArgb(37, 44, 55);
    readonly Color border = Color.FromArgb(48, 57, 72);
    readonly TextBox song = new TextBox();
    readonly Label status = new Label();
    readonly TextBox audioUrl = new TextBox();
    readonly Button create = new Button();
    readonly Button openVideo = new Button();
    readonly Button openAudio = new Button();
    readonly Button chooseAudio = new Button();
    readonly Button details = new Button();
    readonly ProgressBar progress = new ProgressBar();
    readonly string providerFile = Path.Combine(Environment.GetFolderPath(
        Environment.SpecialFolder.LocalApplicationData), "VHS Studio", "modelapi.dat");
    string video, notes, error, audioSource, videoWithAudio;

    [STAThread]
    static void Main(string[] args)
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        using (var studio = new Studio())
        {
            if (args.Length == 1 && args[0] == "--check") return;
            Application.Run(studio);
        }
    }

    Studio()
    {
        Text = "VHS Studio";
        ClientSize = new Size(1120, 700);
        StartPosition = FormStartPosition.CenterScreen;
        FormBorderStyle = FormBorderStyle.FixedSingle;
        MaximizeBox = false;
        BackColor = Color.FromArgb(11, 14, 19);
        ForeColor = ink;
        Font = new Font("Segoe UI", 11);
        var nav = AddCard(18, 18, 178, 664);
        AddLabel(nav, "VHS Studio", 20, 24, 140, 36, 20, ink, true);
        AddLabel(nav, "WORKSPACE", 20, 92, 135, 20, 9, muted, true);
        AddLabel(nav, "⌕   Tìm bài hát", 20, 128, 140, 28, 11, ink, true);
        AddLabel(nav, "▣   Dự án", 20, 170, 140, 28, 11, muted);
        AddLabel(nav, "⚙   Cài đặt", 20, 212, 140, 28, 11, muted);
        AddLabel(nav, "────────────────", 20, 270, 140, 20, 9, border);
        AddLabel(nav, "VHS song studio", 20, 620, 140, 20, 9, muted);
        var header = new Panel { BackColor = BackColor };
        header.SetBounds(220, 18, 882, 64);
        Controls.Add(header);
        AddLabel(header, "Tìm bài hát", 0, 4, 200, 32, 22, ink, true);
        var login = new Button();
        SetupButton(header, login, "Đăng nhập Codex", 530, 8, 166, false);
        var provider = new Button();
        SetupButton(header, provider, "ModelAPI.vn", 708, 8, 126, false);

        var input = AddCard(220, 94, 560, 430);
        AddLabel(input, "Tìm kiếm", 24, 22, 500, 28, 16, ink, true);
        SetupInput(input, song, "Tên bài hát hoặc nghệ sĩ", 24, 66, 512);
        AddLabel(input, "Nhập tên bài, nghệ sĩ hoặc cả hai. Kết quả gần giống sẽ được gợi ý.", 24, 116, 510, 24, 10, muted);
        AddLabel(input, "Nguồn nhạc tùy chọn", 24, 166, 510, 23, 11, ink, true);
        SetupInput(input, audioUrl, "Link YouTube hoặc tệp nhạc", 24, 198, 350);
        SetupButton(input, chooseAudio, "Chọn bản thu", 390, 198, 146, false);
        AddLabel(input, "Bạn có thể để trống để tự tìm bản thu sau khi chọn bài.", 24, 248, 510, 24, 10, muted);
        SetupButton(input, create, "Tìm và xem thử bài hát", 24, 300, 512, true);
        AddLabel(input, "Bước dựng chỉ bắt đầu sau khi bạn xác nhận đoạn nhạc.", 24, 362, 510, 24, 10, muted);
        audioUrl.Parent.Visible = false;
        chooseAudio.Parent.Visible = false;
        foreach (var label in input.Controls.OfType<Label>().Where(item => item.Text.Contains("Nguồn") || item.Text.Contains("Bạn có thể")))
            label.Visible = false;

        var output = AddCard(220, 542, 560, 140);
        AddLabel(output, "Video đã tạo", 24, 15, 500, 28, 15, ink, true);
        SetupButton(output, openAudio, "Mở bản có nhạc", 24, 60, 156, false);
        SetupButton(output, openVideo, "Mở bản không tiếng", 190, 60, 180, false);
        SetupButton(output, details, "Mốc / lỗi", 380, 60, 156, false);
        openVideo.Enabled = openAudio.Enabled = details.Enabled = false;

        var preview = AddCard(800, 94, 302, 588);
        AddLabel(preview, "Xem trước", 19, 15, 218, 30, 17, ink, true);
        AddLabel(preview, "9:16", 245, 19, 41, 24, 11, muted);
        var poster = new PictureBox { BackColor = BackColor, SizeMode = PictureBoxSizeMode.Zoom,
            AccessibleName = "Ảnh mẫu video dọc VHS", TabStop = false };
        poster.SetBounds(50, 54, 201, 358);
        using (var sample = typeof(Studio).Assembly.GetManifestResourceStream("VhsPoster"))
        {
            if (sample != null)
                using (var image = Image.FromStream(sample)) poster.Image = new Bitmap(image);
        }
        Disposed += delegate { if (poster.Image != null) poster.Image.Dispose(); };
        preview.Controls.Add(poster);
        status.SetBounds(19, 438, 264, 58);
        status.ForeColor = muted;
        status.Text = "Sẵn sàng tạo video.";
        preview.Controls.Add(status);
        progress.SetBounds(19, 510, 264, 7);
        progress.Style = ProgressBarStyle.Marquee;
        progress.Visible = false;
        preview.Controls.Add(progress);
        ActiveControl = song;
        AcceptButton = create;
        create.Click += async delegate
        {
            if (ShowSourceDialog()) await CreateVideo();
        };
        login.Click += delegate
        {
            try
            {
                Process.Start(new ProcessStartInfo("cmd.exe", "/k codex login") { WorkingDirectory = root });
                status.Text = "Hoàn tất đăng nhập trong cửa sổ Codex, sau đó bấm Tạo video.";
            }
            catch (Exception ex) { ShowError(ex.Message); }
        };
        openVideo.Click += delegate { OpenFile(video); };
        openAudio.Click += delegate { OpenFile(videoWithAudio); };
        chooseAudio.Click += delegate
        {
            if (audioSource != null)
            {
                audioSource = null;
                chooseAudio.Text = "Chọn bản thu";
                audioUrl.ReadOnly = false;
                audioUrl.Clear();
                return;
            }
            using (var file = new OpenFileDialog { Filter = "Tệp nhạc (*.mp3;*.wav;*.m4a;*.aac;*.flac;*.ogg)|*.mp3;*.wav;*.m4a;*.aac;*.flac;*.ogg",
                InitialDirectory = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Downloads", "Music") })
            {
                if (file.ShowDialog(this) != DialogResult.OK) return;
                audioSource = file.FileName;
                chooseAudio.Text = "Bỏ bản thu";
                audioUrl.Text = Path.GetFileName(audioSource);
                audioUrl.ReadOnly = true;
            }
        };
        provider.Click += delegate
        {
            try { ConfigureProvider(); }
            catch (Exception ex) { ShowError(ex.Message); }
        };
        details.Click += delegate
        {
            if (notes != null) OpenFile(notes);
            else ShowError(error);
        };
        FormClosing += delegate(object sender, FormClosingEventArgs args)
        {
            if (progress.Visible) args.Cancel = true;
        };
    }

    string[] ReadProvider()
    {
        if (!File.Exists(providerFile)) return null;
        byte[] clear = ProtectedData.Unprotect(File.ReadAllBytes(providerFile), null, DataProtectionScope.CurrentUser);
        return new JavaScriptSerializer().Deserialize<string[]>(Encoding.UTF8.GetString(clear));
    }

    void ConfigureProvider()
    {
        string[] saved = ReadProvider();
        using (var dialog = new Form
        {
            Text = "ModelAPI.vn", ClientSize = new Size(520, 275), Font = Font,
            StartPosition = FormStartPosition.CenterParent, FormBorderStyle = FormBorderStyle.FixedDialog,
            MinimizeBox = false, MaximizeBox = false
        })
        {
            var keyLabel = new Label { Text = saved == null ? "Khóa API" : "Khóa đã lưu · để trống để giữ khóa cũ" };
            keyLabel.SetBounds(20, 16, 420, 25);
            var key = new TextBox { UseSystemPasswordChar = true };
            key.SetBounds(20, 44, 480, 30);
            var modelLabel = new Label { Text = "Tên model trên ModelAPI.vn" };
            modelLabel.SetBounds(20, 91, 420, 25);
            var model = new ComboBox { Text = saved == null ? "" : saved[0] };
            model.SetBounds(20, 119, 282, 30);
            var load = new Button { Text = "Tải danh sách model" };
            load.SetBounds(312, 116, 188, 34);
            var feedback = new Label();
            feedback.SetBounds(20, 159, 480, 45);
            var save = new Button { Text = "Lưu" };
            save.SetBounds(20, 217, 104, 38);
            var remove = new Button { Text = "Bỏ khóa đã lưu", Enabled = saved != null };
            remove.SetBounds(138, 217, 160, 38);
            var close = new Button { Text = "Đóng", DialogResult = DialogResult.Cancel };
            close.SetBounds(396, 217, 104, 38);
            dialog.Controls.AddRange(new Control[] { keyLabel, key, modelLabel, model, load, feedback, save, remove, close });
            dialog.AcceptButton = save;
            dialog.CancelButton = close;
            load.Click += async delegate
            {
                string value = key.Text.Trim();
                if (value.Length == 0 && saved != null) value = saved[1];
                if (value.Length == 0)
                {
                    feedback.Text = "Nhập khóa API trước khi tải danh sách.";
                    key.Focus();
                    return;
                }

                load.Enabled = save.Enabled = remove.Enabled = key.Enabled = false;
                feedback.Text = "Đang tải danh sách…";
                try
                {
                    string[] models = await LoadModels(value);
                    if (dialog.IsDisposed) return;
                    string previous = model.Text;
                    model.Items.Clear();
                    model.Items.AddRange(models);
                    if (models.Contains(previous)) model.SelectedItem = previous;
                    else model.Text = "";
                    feedback.Text = models.Length == 0
                        ? "Khóa này chưa có model khả dụng."
                        : "Chọn một model trong danh sách rồi bấm Lưu.";
                    model.DroppedDown = models.Length > 0;
                }
                catch (Exception ex)
                {
                    if (!dialog.IsDisposed) feedback.Text = ex is InvalidOperationException
                        ? ex.Message : "Không tải được danh sách. Kiểm tra kết nối và thử lại.";
                }
                finally
                {
                    if (!dialog.IsDisposed)
                    {
                        load.Enabled = save.Enabled = key.Enabled = true;
                        remove.Enabled = saved != null;
                    }
                }
            };
            save.Click += delegate
            {
                string value = key.Text.Trim();
                if (value.Length == 0 && saved != null) value = saved[1];
                string modelName = model.Text.Trim();
                if (value.Length == 0 || !Regex.IsMatch(modelName, @"\A[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}\z"))
                {
                    MessageBox.Show(dialog, "Nhập khóa API và đúng tên model.", "ModelAPI.vn");
                    return;
                }
                try
                {
                    Directory.CreateDirectory(Path.GetDirectoryName(providerFile));
                    string serialized = new JavaScriptSerializer().Serialize(new[] { modelName, value });
                    File.WriteAllBytes(providerFile, ProtectedData.Protect(Encoding.UTF8.GetBytes(serialized),
                        null, DataProtectionScope.CurrentUser));
                    status.Text = "Đã lưu cấu hình ModelAPI.vn.";
                    dialog.Close();
                }
                catch (Exception ex) { MessageBox.Show(dialog, ex.Message, "ModelAPI.vn"); }
            };
            remove.Click += delegate
            {
                try
                {
                    File.Delete(providerFile);
                    status.Text = "Đã bỏ khóa ModelAPI.vn.";
                    dialog.Close();
                }
                catch (Exception ex) { MessageBox.Show(dialog, ex.Message, "ModelAPI.vn"); }
            };
            dialog.ShowDialog(this);
        }
    }

    static async Task<string[]> LoadModels(string key)
    {
        using (var client = new HttpClient(new HttpClientHandler { AllowAutoRedirect = false }))
        {
            client.Timeout = TimeSpan.FromSeconds(15);
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", key);
            using (var response = await client.GetAsync("https://modelapi.vn/v1/models"))
            {
                if (response.StatusCode == System.Net.HttpStatusCode.Unauthorized ||
                    response.StatusCode == System.Net.HttpStatusCode.Forbidden)
                    throw new InvalidOperationException("ModelAPI.vn từ chối khóa. Kiểm tra khóa và quyền truy cập.");
                if (!response.IsSuccessStatusCode)
                    throw new InvalidOperationException("ModelAPI.vn trả lỗi HTTP " + (int)response.StatusCode + ".");
                var result = new JavaScriptSerializer().Deserialize<ModelList>(await response.Content.ReadAsStringAsync());
                if (result == null || result.data == null)
                    throw new InvalidOperationException("ModelAPI.vn trả danh sách không đúng định dạng.");
                return result.data.Where(item => item != null && !String.IsNullOrEmpty(item.id))
                    .Select(item => item.id).Distinct()
                    .OrderByDescending(id => id.IndexOf("codex", StringComparison.OrdinalIgnoreCase) >= 0)
                    .ThenBy(id => id, StringComparer.OrdinalIgnoreCase).ToArray();
            }
        }
    }

    sealed class ModelList { public ModelEntry[] data { get; set; } }
    sealed class ModelEntry { public string id { get; set; } }

    Panel AddCard(int x, int y, int width, int height)
    {
        var card = new Panel { BackColor = surface };
        card.SetBounds(x, y, width, height);
        card.Paint += delegate(object sender, PaintEventArgs args)
        {
            using (var pen = new Pen(border))
                args.Graphics.DrawRectangle(pen, 0, 0, card.ClientSize.Width - 1, card.ClientSize.Height - 1);
        };
        Controls.Add(card);
        return card;
    }

    void AddLabel(Control parent, string text, int x, int y, int width, int height, int size, Color color, bool bold = false)
    {
        var label = new Label { Text = text, ForeColor = color, Font = new Font("Segoe UI", size, bold ? FontStyle.Bold : FontStyle.Regular) };
        label.SetBounds(x, y, width, height);
        parent.Controls.Add(label);
    }

    void SetupInput(Control parent, TextBox box, string name, int x, int y, int width)
    {
        var frame = new Panel { BackColor = field };
        frame.SetBounds(x, y, width, 41);
        frame.Paint += delegate(object sender, PaintEventArgs args)
        {
            using (var pen = new Pen(box.Focused ? ink : border))
                args.Graphics.DrawRectangle(pen, 0, 0, frame.ClientSize.Width - 1, frame.ClientSize.Height - 1);
        };
        box.AccessibleName = name;
        box.BorderStyle = BorderStyle.None;
        box.BackColor = field;
        box.ForeColor = ink;
        box.Font = new Font("Segoe UI", 12);
        box.SetBounds(11, 10, width - 22, 24);
        box.Enter += delegate { frame.Invalidate(); };
        box.Leave += delegate { frame.Invalidate(); };
        frame.MouseDown += delegate { box.Focus(); };
        frame.Controls.Add(box);
        parent.Controls.Add(frame);
    }

    void SetupButton(Control parent, Button button, string text, int x, int y, int width, bool primary)
    {
        button.Text = text;
        button.SetBounds(x, y, width, 40);
        button.FlatStyle = FlatStyle.Flat;
        button.FlatAppearance.BorderSize = primary ? 0 : 1;
        button.FlatAppearance.BorderColor = border;
        button.FlatAppearance.MouseOverBackColor = primary ? Color.FromArgb(175, 132, 255) : Color.FromArgb(49, 59, 74);
        button.BackColor = primary ? Color.FromArgb(155, 108, 255) : field;
        button.ForeColor = ink;
        button.Font = new Font("Segoe UI", 10, primary ? FontStyle.Bold : FontStyle.Regular);
        button.Cursor = Cursors.Hand;
        parent.Controls.Add(button);
    }

    bool ShowSourceDialog()
    {
        using (var dialog = new Form { Text = "02 · Chọn nguồn nhạc", ClientSize = new Size(620, 300),
            StartPosition = FormStartPosition.CenterParent, BackColor = BackColor, ForeColor = ink, Font = Font })
        {
            var heading = new Label { Text = "Chọn nguồn nhạc", ForeColor = ink,
                Font = new Font("Segoe UI", 17, FontStyle.Bold) };
            heading.SetBounds(24, 22, 560, 34);
            var hint = new Label { Text = "Có thể dùng link trực tiếp hoặc chọn bản thu trên máy.", ForeColor = muted };
            hint.SetBounds(24, 62, 560, 25);
            var link = new TextBox { Text = audioUrl.Text, BackColor = field, ForeColor = ink, BorderStyle = BorderStyle.FixedSingle };
            link.SetBounds(24, 108, 400, 40);
            var browse = new Button { Text = "Chọn tệp", BackColor = field, ForeColor = ink, FlatStyle = FlatStyle.Flat };
            browse.SetBounds(438, 108, 140, 40);
            browse.Click += delegate
            {
                using (var file = new OpenFileDialog { Filter = "Tệp nhạc (*.mp3;*.wav;*.m4a;*.aac;*.flac;*.ogg)|*.mp3;*.wav;*.m4a;*.aac;*.flac;*.ogg" })
                {
                    if (file.ShowDialog(dialog) != DialogResult.OK) return;
                    audioSource = file.FileName;
                    link.Text = Path.GetFileName(file.FileName);
                }
            };
            var cancel = new Button { Text = "Quay lại", DialogResult = DialogResult.Cancel, BackColor = field, ForeColor = ink, FlatStyle = FlatStyle.Flat };
            cancel.SetBounds(308, 220, 126, 42);
            var next = new Button { Text = "Tiếp tục tìm bài", DialogResult = DialogResult.OK, BackColor = Color.FromArgb(155, 108, 255), ForeColor = Color.White, FlatStyle = FlatStyle.Flat };
            next.SetBounds(448, 220, 130, 42);
            dialog.Controls.AddRange(new Control[] { heading, hint, link, browse, cancel, next });
            dialog.AcceptButton = next;
            dialog.CancelButton = cancel;
            if (dialog.ShowDialog(this) != DialogResult.OK) return false;
            audioUrl.Text = audioSource == null ? link.Text.Trim() : Path.GetFileName(audioSource);
            return true;
        }
    }

    async Task CreateVideo()
    {
        string name = song.Text.Trim();
        if (name.Length == 0)
        {
            status.Text = "Nhập tên bài hát để bắt đầu.";
            song.Focus();
            return;
        }
        string recordingUrl = audioSource == null ? audioUrl.Text.Trim() : "";
        Uri address;
        if (recordingUrl.Length > 0 && (!Uri.TryCreate(recordingUrl, UriKind.Absolute, out address)
            || (address.Scheme != Uri.UriSchemeHttp && address.Scheme != Uri.UriSchemeHttps)
            || address.Host.Length == 0 || address.UserInfo.Length > 0))
        {
            status.Text = "Dán link YouTube hoặc link tệp nhạc bắt đầu bằng https:// hoặc http://.";
            audioUrl.Focus();
            return;
        }
        create.Enabled = song.Enabled = chooseAudio.Enabled = audioUrl.Enabled = openVideo.Enabled = openAudio.Enabled = details.Enabled = false;
        progress.Visible = true;
        status.Text = "Đang mở Codex…";
        video = notes = error = videoWithAudio = null;
        details.Text = "Mốc ghép nhạc";
        string choices = null;
        string audioError = null;
        string selectedAudio = audioSource;
        try
        {
            string arguments = "-B vhs_ai.py --gui";
            if (selectedAudio != null) arguments += " --audio \"" + selectedAudio + "\"";
            var launch = new ProcessStartInfo("python.exe", arguments)
            {
                WorkingDirectory = Path.Combine(root, "VHS Studio files"), CreateNoWindow = true, UseShellExecute = false,
                RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true,
                StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8
            };
            launch.EnvironmentVariables["PYTHONUTF8"] = "1";
            launch.EnvironmentVariables["VHS_AUDIO_URL"] = recordingUrl;
            string[] saved = ReadProvider();
            if (saved != null)
            {
                launch.EnvironmentVariables["VHS_MODELAPI_MODEL"] = saved[0];
                launch.EnvironmentVariables["VHS_MODELAPI_KEY"] = saved[1];
            }
            using (var process = Process.Start(launch))
            {
                var errors = process.StandardError.ReadToEndAsync();
                var json = new JavaScriptSerializer();
                byte[] input = Encoding.UTF8.GetBytes(name + "\n");
                process.StandardInput.BaseStream.Write(input, 0, input.Length);
                string line;
                while ((line = await process.StandardOutput.ReadLineAsync()) != null)
                {
                    var evt = json.Deserialize<Dictionary<string, string>>(line);
                    string stage;
                    if (evt.TryGetValue("stage", out stage))
                        status.Text = stage == "search" ? "Đang tìm lời có mốc và dịch sang tiếng Việt…"
                            : stage == "audio" ? (recordingUrl.Length == 0 ? "Đang tìm bản thu trên YouTube và ghép nhạc…"
                                : "Đang tải bản thu từ link và ghép nhạc…") : "Đang dựng và xuất MP4…";
                    else if (evt.TryGetValue("choices", out choices))
                        status.Text = "Tìm thấy nhiều bài cùng tên.";
                    else if (evt.ContainsKey("preview"))
                    {
                        bool proceed = ShowPreview(evt["preview"]);
                        byte[] answer = Encoding.UTF8.GetBytes(proceed ? "yes\n" : "no\n");
                        process.StandardInput.BaseStream.Write(answer, 0, answer.Length);
                        process.StandardInput.BaseStream.Flush();
                        if (!proceed) process.StandardInput.BaseStream.Close();
                    }
                    else
                    {
                        video = evt["video"];
                        notes = evt["notes"];
                        evt.TryGetValue("with_audio", out videoWithAudio);
                        evt.TryGetValue("audio_error", out audioError);
                    }
                }
                string log = await errors;
                await Task.Run(() => process.WaitForExit());
                if (process.ExitCode != 0 || (choices == null && (!File.Exists(video) || !File.Exists(notes))))
                    throw new InvalidOperationException(String.IsNullOrWhiteSpace(log) ? "Chưa tạo được video." : log.Trim());
            }
            if (choices != null)
            {
                string picked = PickTrack(choices);
                if (picked != null)
                {
                    song.Text = picked;
                    BeginInvoke(new Action(() => create.PerformClick()));
                }
                return;
            }
            openAudio.Enabled = File.Exists(videoWithAudio);
            status.Text = audioError ?? (openAudio.Enabled ? "Đã xuất hai bản video." : "Đã xuất bản không tiếng.");
            openVideo.Enabled = details.Enabled = true;
            if (audioError == null)
            {
                audioSource = null;
                chooseAudio.Text = "Chọn bản thu";
                audioUrl.ReadOnly = false;
                audioUrl.Clear();
            }
        }
        catch (Exception ex)
        {
            error = ex.Message;
            notes = null;
            status.Text = error.IndexOf("chưa đăng nhập", StringComparison.OrdinalIgnoreCase) >= 0
                ? "Bạn cần đăng nhập Codex lần đầu." : "Chưa tạo được video. Mở Chi tiết lỗi để xem lý do.";
            details.Text = "Chi tiết lỗi";
            details.Enabled = true;
        }
        finally
        {
            progress.Visible = false;
            create.Enabled = song.Enabled = chooseAudio.Enabled = audioUrl.Enabled = true;
        }
    }

    bool ShowPreview(string serialized)
    {
        var data = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(serialized);
        var cues = data["cues"] as object[];
        string lines = cues == null ? "" : String.Join("\n", cues.Select(cue =>
        {
            var item = cue as Dictionary<string, object>;
            return item["original"] + "\n" + item["translation"];
        }));
        using (var dialog = new Form { Text = "Xem thử trước khi dựng", ClientSize = new Size(620, 470),
            StartPosition = FormStartPosition.CenterParent, BackColor = BackColor, ForeColor = ink, Font = Font })
        {
            var heading = new Label { Text = data["title"] + " — " + data["artist"], ForeColor = ink,
                Font = new Font("Segoe UI", 16, FontStyle.Bold) };
            heading.SetBounds(24, 20, 560, 34);
            var info = new Label { Text = String.Format("Đoạn {0:0.0}–{1:0.0} giây · kiểm tra lời và bản dịch trước khi xuất", Convert.ToDouble(data["start"]), Convert.ToDouble(data["start"]) + Convert.ToDouble(data["duration"])), ForeColor = muted };
            info.SetBounds(24, 60, 560, 25);
            var preview = new TextBox { Multiline = true, ReadOnly = true, ScrollBars = ScrollBars.Vertical, Text = lines,
                BackColor = field, ForeColor = ink, BorderStyle = BorderStyle.FixedSingle, Font = new Font("Segoe UI", 12) };
            preview.SetBounds(24, 100, 560, 270);
            var cancel = new Button { Text = "Đổi bài / Hủy", DialogResult = DialogResult.Cancel, Width = 150, Height = 42 };
            cancel.SetBounds(258, 400, 150, 42);
            var confirm = new Button { Text = "Xác nhận dựng", DialogResult = DialogResult.OK, Width = 150, Height = 42,
                BackColor = Color.FromArgb(37, 201, 134), ForeColor = Color.White, FlatStyle = FlatStyle.Flat };
            confirm.SetBounds(434, 400, 150, 42);
            dialog.Controls.AddRange(new Control[] { heading, info, preview, cancel, confirm });
            dialog.AcceptButton = confirm;
            dialog.CancelButton = cancel;
            return dialog.ShowDialog(this) == DialogResult.OK;
        }
    }

    string PickTrack(string choices)
    {
        using (var dialog = new Form { Text = "Có nhiều bài cùng tên", ClientSize = new Size(640, 380),
            Font = Font, StartPosition = FormStartPosition.CenterParent })
        {
            var heading = new Label { Text = "Chọn đúng nghệ sĩ trước khi tạo video.", Dock = DockStyle.Top, Height = 35 };
            var list = new ListBox { Dock = DockStyle.Fill, HorizontalScrollbar = true };
            var tracks = choices.Split('\n');
            foreach (string track in tracks)
            {
                int separator = track.LastIndexOf(" - ", StringComparison.Ordinal);
                list.Items.Add(separator < 0 ? track : track.Substring(separator + 3) + "  —  " + track.Substring(0, separator));
            }
            var select = new Button { Text = "Tạo video cho bài đã chọn", Dock = DockStyle.Bottom,
                Height = 44, Enabled = false, DialogResult = DialogResult.OK };
            list.SelectedIndexChanged += delegate
            {
                select.Enabled = list.SelectedIndex >= 0;
                if (select.Enabled) select.Text = "Dùng " + list.SelectedItem;
            };
            dialog.Controls.Add(list);
            dialog.Controls.Add(select);
            dialog.Controls.Add(heading);
            return dialog.ShowDialog(this) == DialogResult.OK && list.SelectedIndex >= 0
                ? tracks[list.SelectedIndex] : null;
        }
    }

    void OpenFile(string path)
    {
        try { Process.Start(new ProcessStartInfo(path) { UseShellExecute = true }); }
        catch (Exception ex) { ShowError(ex.Message); }
    }

    void ShowError(string message)
    {
        using (var dialog = new Form { Text = "VHS Studio", ClientSize = new Size(660, 310), StartPosition = FormStartPosition.CenterParent })
        {
            dialog.Controls.Add(new TextBox { Text = message, Multiline = true, ReadOnly = true, ScrollBars = ScrollBars.Vertical, Dock = DockStyle.Fill });
            dialog.ShowDialog(this);
        }
    }
}
