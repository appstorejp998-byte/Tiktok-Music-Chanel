using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Media;
using System.Security.Cryptography;
using System.Collections.Generic;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;

sealed class SearchUi : Form
{
    readonly Color background = Color.FromArgb(11, 14, 19);
    readonly Color card = Color.FromArgb(23, 28, 36);
    readonly Color row = Color.FromArgb(37, 44, 55);
    readonly Color rowMuted = Color.FromArgb(29, 35, 45);
    readonly Color text = Color.FromArgb(238, 242, 248);
    readonly Color muted = Color.FromArgb(157, 167, 184);
    readonly Color purple = Color.FromArgb(185, 112, 255);
    readonly Color pink = Color.FromArgb(235, 91, 145);
    readonly TextBox query = new TextBox();
    readonly Label status = new Label();
    readonly Panel results = new Panel();
    readonly Panel searchPage = new Panel();
    readonly Panel confirmationPage = new Panel();
    readonly Label searchStep = new Label();
    readonly Label confirmationStep = new Label();
    readonly Label previewStep = new Label();

    [STAThread]
    static void Main()
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new SearchUi());
    }

    SearchUi()
    {
        Text = "VHS Studio · Tìm bài hát";
        ClientSize = new Size(620, 424);
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = background;
        ForeColor = text;
        Font = new Font("Segoe UI", 10);
        FormBorderStyle = FormBorderStyle.None;
        MaximizeBox = false;

        var titleBar = new Panel { BackColor = background };
        titleBar.SetBounds(0, 0, 620, 34);
        titleBar.Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right;
        Controls.Add(titleBar);
        searchStep.Text = "01 Tìm bài hát";
        searchStep.SetBounds(22, 0, 110, 34);
        searchStep.TextAlign = ContentAlignment.MiddleLeft;
        confirmationStep.Text = "›   02 Xác nhận bài hát";
        confirmationStep.SetBounds(132, 0, 170, 34);
        confirmationStep.TextAlign = ContentAlignment.MiddleLeft;
        previewStep.Text = "›   03 Xem thử đoạn";
        previewStep.SetBounds(302, 0, 190, 34);
        previewStep.TextAlign = ContentAlignment.MiddleLeft;
        titleBar.Controls.AddRange(new Control[] { searchStep, confirmationStep, previewStep });
        var minimize = WindowButton("—");
        minimize.SetBounds(530, 0, 30, 30);
        minimize.Click += delegate { WindowState = FormWindowState.Minimized; };
        var maximize = WindowButton("□");
        maximize.SetBounds(560, 0, 30, 30);
        maximize.Click += delegate { WindowState = WindowState == FormWindowState.Maximized ? FormWindowState.Normal : FormWindowState.Maximized; };
        var close = WindowButton("×");
        close.SetBounds(590, 0, 30, 30);
        close.Click += delegate { Close(); };
        foreach (var button in new[] { minimize, maximize, close })
            button.Anchor = AnchorStyles.Top | AnchorStyles.Right;
        titleBar.Controls.AddRange(new Control[] { minimize, maximize, close });

        var panel = searchPage;
        panel.BackColor = card;
        panel.SetBounds(0, 34, 620, 390);
        panel.Anchor = AnchorStyles.Top | AnchorStyles.Bottom | AnchorStyles.Left | AnchorStyles.Right;
        panel.Paint += delegate(object sender, PaintEventArgs e)
        {
            using (var pen = new Pen(Color.FromArgb(48, 57, 72)))
                e.Graphics.DrawRectangle(pen, 0, 0, panel.Width - 1, panel.Height - 1);
        };
        Controls.Add(panel);

        AddLabel(panel, "01 · Tìm bài hát", 22, 18, 520, 28, 16, text, true);
        AddLabel(panel, "Màn hình chính, ưu tiên tìm kiếm", 22, 47, 520, 20, 9, muted, false);

        var searchFrame = new Panel { BackColor = row };
        searchFrame.SetBounds(22, 80, 540, 42);
        searchFrame.Paint += delegate(object sender, PaintEventArgs e)
        {
            using (var pen = new Pen(Color.FromArgb(37, 44, 55)))
                e.Graphics.DrawRectangle(pen, 0, 0, searchFrame.Width - 1, searchFrame.Height - 1);
        };
        panel.Controls.Add(searchFrame);
        AddLabel(searchFrame, "⌕", 13, 10, 20, 20, 11, muted, false);
        query.BorderStyle = BorderStyle.None;
        query.BackColor = row;
        query.ForeColor = text;
        query.Font = new Font("Segoe UI", 10);
        query.Text = "Mary On A Cross - Ghost";
        query.SetBounds(38, 10, 450, 22);
        searchFrame.Controls.Add(query);
        var clear = new Label { Text = "×", ForeColor = muted, Cursor = Cursors.Hand };
        clear.SetBounds(512, 10, 20, 20);
        clear.Click += delegate { query.Clear(); query.Focus(); };
        searchFrame.Controls.Add(clear);

        AddLabel(panel, "Kết quả tìm kiếm", 22, 140, 520, 22, 10, text, false);
        results.SetBounds(22, 171, 540, 86);
        results.BackColor = card;
        panel.Controls.Add(results);
        AddLabel(panel, "Nguồn lời: LRCLIB · Có mốc thời gian · 2 kết quả", 22, 296, 520, 20, 9, muted, false);
        status.SetBounds(22, 322, 520, 20);
        status.ForeColor = muted;
        status.Text = "Chọn một kết quả để tiếp tục.";
        panel.Controls.Add(status);
        query.SelectAll();
        query.KeyDown += async delegate(object sender, KeyEventArgs args)
        {
            if (args.KeyCode == Keys.Enter) { args.SuppressKeyPress = true; await SearchTracks(); }
        };
        query.TextChanged += delegate { status.Text = "Nhấn Enter để tìm bài hát."; };
        confirmationPage.BackColor = card;
        confirmationPage.Bounds = searchPage.Bounds;
        confirmationPage.Anchor = searchPage.Anchor;
        Controls.Add(confirmationPage);
        ShowSearch();
    }

    void ShowSearch()
    {
        confirmationPage.Hide();
        searchPage.Show();
        searchStep.ForeColor = purple;
        confirmationStep.ForeColor = muted;
        previewStep.ForeColor = muted;
        Text = "VHS Studio · Tìm bài hát";
        query.Focus();
    }

    Button WindowButton(string value)
    {
        return new Button { Text = value, FlatStyle = FlatStyle.Flat, FlatAppearance = { BorderSize = 0 },
            BackColor = background, ForeColor = muted, Font = new Font("Segoe UI", 10), Cursor = Cursors.Hand };
    }

    void AddResult(Control parent, int x, int y, Track track, string subtitle, Color dot, bool subdued)
    {
        var item = new Panel { BackColor = subdued ? rowMuted : row, Cursor = Cursors.Hand };
        item.SetBounds(x, y, 540, 38);
        var marker = new Panel { BackColor = dot, Cursor = Cursors.Hand };
        marker.SetBounds(12, 9, 20, 20);
        item.Controls.Add(marker);
        AddLabel(item, track.title, 45, 5, 430, 16, 9, text, false);
        AddLabel(item, subtitle, 45, 21, 430, 13, 8, muted, false);
        AddLabel(item, "›", 510, 9, 18, 20, 10, muted, false);
        EventHandler select = delegate { ShowConfirmation(track); };
        item.Click += select;
        foreach (Control child in item.Controls)
            child.Click += select;
        parent.Controls.Add(item);
    }

    async Task SearchTracks()
    {
        string value = query.Text.Trim();
        if (value.Length == 0) return;
        results.Controls.Clear();
        status.Text = "Đang tìm bài hát…";
        try
        {
            var launch = new ProcessStartInfo("python.exe", "-B vhs_ai.py --search-only")
            {
                WorkingDirectory = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "VHS Studio files"),
                UseShellExecute = false, CreateNoWindow = true, RedirectStandardInput = true,
                RedirectStandardOutput = true, RedirectStandardError = true, StandardOutputEncoding = Encoding.UTF8
            };
            using (var process = Process.Start(launch))
            {
                await process.StandardInput.WriteAsync(value);
                process.StandardInput.Close();
                string output = await process.StandardOutput.ReadToEndAsync();
                await process.StandardError.ReadToEndAsync();
                await Task.Run(() => process.WaitForExit());
                var tracks = new JavaScriptSerializer().Deserialize<List<Track>>(output) ?? new List<Track>();
                int y = 0;
                foreach (var track in tracks.Take(2))
                {
                    bool exact = track.title.Equals(value.Split(new[] { " - " }, StringSplitOptions.None)[0].Trim(), StringComparison.OrdinalIgnoreCase);
                    AddResult(results, 0, y, track, track.artist + (exact ? " · Khớp chính xác" : " · Gợi ý gần giống"), exact ? purple : pink, !exact);
                    y += 47;
                }
                status.Text = tracks.Count == 0 ? "Không tìm thấy kết quả." : "Chọn một kết quả để tiếp tục.";
            }
        }
        catch (Exception ex) { status.Text = "Không tìm được bài hát: " + ex.Message; }
    }

    sealed class Track { public string title { get; set; } public string artist { get; set; } public double duration { get; set; } }

    void ShowConfirmation(Track track)
    {
        var panel = OpenTrackPage("Xác nhận bài hát", "Kiểm tra phiên bản trước khi dựng", false);
        AddLabel(panel, "BÀI ĐÃ CHỌN", 174, 86, 190, 18, 8, muted, false);
        AddLabel(panel, track.title, 174, 108, 416, 28, 16, text, true);
        AddLabel(panel, track.artist, 174, 138, 416, 20, 10, muted, false);
        AddLabel(panel, "Nguồn lời", 174, 180, 190, 18, 8, muted, false);
        AddLabel(panel, "LRCLIB", 174, 199, 250, 20, 9, text, false);
        AddLabel(panel, "Đoạn nổi bật dự kiến", 174, 230, 250, 18, 8, muted, false);
        AddLabel(panel, "Khoảng 30 giây", 174, 249, 250, 20, 9, text, false);
        var next = TrackButton(panel, "Xem thử đoạn", 369, 286, 130, true);
        var back = TrackButton(panel, "Đổi bài", 510, 286, 80, false);
        next.Click += delegate { ShowSegmentPreview(track); };
        back.Click += delegate { ShowSearch(); };
        next.Focus();
    }

    Button TrackButton(Panel panel, string label, int x, int y, int width, bool primary)
    {
        var button = new Button { Text = label, BackColor = primary ? purple : row,
            ForeColor = primary ? background : text, FlatStyle = FlatStyle.Flat,
            FlatAppearance = { BorderSize = 0 } };
        button.SetBounds(x, y, width, 34);
        panel.Controls.Add(button);
        return button;
    }

    Panel OpenTrackPage(string title, string subtitle, bool preview, Control previewFrame = null)
    {
        var panel = confirmationPage;
        while (panel.Controls.Count > 0)
            panel.Controls[0].Dispose();
        ClientSize = new Size(preview ? 900 : 620, 424);
        AddLabel(panel, (preview ? "03 · " : "02 · ") + title, 24, 20, 566, 28, 16, text, true);
        AddLabel(panel, subtitle, 24, 48, 566, 20, 9, muted, false);
        var poster = new Panel { BackColor = Color.FromArgb(9, 11, 16) };
        poster.SetBounds(24, 82, preview ? 146 : 126, preview ? 264 : 170);
        panel.Controls.Add(poster);
        poster.Paint += delegate(object sender, PaintEventArgs e)
        {
            using (var pen = new Pen(purple, 2))
                e.Graphics.DrawRectangle(pen, preview ? 27 : 32, 12, preview ? 92 : 62, preview ? 164 : 140);
        };
        if (previewFrame != null)
        {
            previewFrame.SetBounds(27, 12, 92, 164);
            poster.Controls.Add(previewFrame);
        }
        AddLabel(preview ? poster : panel, "Preview 9:16", preview ? 37 : 43, preview ? 191 : 262, 100, 18, 8, muted, false);
        searchPage.Hide();
        panel.Show();
        searchStep.ForeColor = muted;
        confirmationStep.ForeColor = preview ? muted : purple;
        previewStep.ForeColor = preview ? purple : muted;
        Text = "VHS Studio · " + title;
        return panel;
    }

    async void ShowSegmentPreview(Track track)
    {
        var frame = new PictureBox { SizeMode = PictureBoxSizeMode.StretchImage,
            AccessibleName = "Xem trước phụ đề trên video dọc" };
        var caption = new Label { ForeColor = Color.Wheat, BackColor = Color.Transparent,
            TextAlign = ContentAlignment.TopCenter, Font = new Font("Segoe UI", 7, FontStyle.Bold) };
        caption.SetBounds(4, 101, 84, 42);
        frame.Controls.Add(caption);
        frame.Disposed += delegate { if (frame.Image != null) frame.Image.Dispose(); };
        var panel = OpenTrackPage("Xem thử đoạn trước khi dựng", "Nghe thử và chỉnh mốc đoạn bạn muốn dùng", true, frame);
        var editor = new Panel { BackColor = Color.FromArgb(34, 41, 54) };
        editor.SetBounds(186, 82, 410, 264);
        var selection = new Panel { BackColor = editor.BackColor };
        selection.SetBounds(612, 82, 264, 264);
        panel.Controls.AddRange(new Control[] { editor, selection });
        AddLabel(editor, track.title + " · " + track.artist, 16, 14, 235, 32, 10, text, true);
        var range = new Label { ForeColor = muted, TextAlign = ContentAlignment.TopRight };
        range.SetBounds(251, 15, 143, 30);
        editor.Controls.Add(range);
        float[] peaks = new float[0];
        var waveform = new Panel { BackColor = background, AccessibleName = "Dạng sóng đoạn nhạc" };
        waveform.SetBounds(16, 49, 378, 66);
        waveform.Paint += delegate(object sender, PaintEventArgs e)
        {
            using (var pen = new Pen(purple, 2))
            {
                float middle = waveform.Height / 2f;
                for (int i = 0; i < peaks.Length; i++)
                {
                    float x = (i + 0.5f) * waveform.Width / peaks.Length;
                    float height = peaks[i] * (middle - 2);
                    e.Graphics.DrawLine(pen, x, middle - height, x, middle + height);
                }
            }
        };
        editor.Controls.Add(waveform);
        var progress = new Panel { BackColor = background };
        progress.SetBounds(16, 123, 378, 5);
        var played = new Panel { BackColor = Color.FromArgb(37, 201, 134), Dock = DockStyle.Left, Width = 0 };
        progress.Controls.Add(played);
        editor.Controls.Add(progress);
        var lyrics = new TextBox { Multiline = true, ReadOnly = true, ScrollBars = ScrollBars.Vertical,
            BackColor = editor.BackColor, ForeColor = text, BorderStyle = BorderStyle.None, Text = "Đang lấy lời có mốc…" };
        lyrics.SetBounds(16, 143, 378, 83);
        editor.Controls.Add(lyrics);
        var from = new NumericUpDown { Minimum = 0, Maximum = 86400, DecimalPlaces = 2, Increment = 0.5M,
            BackColor = row, ForeColor = text, AccessibleName = "Mốc bắt đầu tính bằng giây" };
        var to = new NumericUpDown { Minimum = 0, Maximum = 86400, DecimalPlaces = 2, Increment = 0.5M,
            BackColor = row, ForeColor = text, Value = 30, AccessibleName = "Mốc kết thúc tính bằng giây" };
        AddLabel(selection, "Chọn đoạn nổi bật", 16, 14, 225, 22, 10, text, true);
        var suggested = TrackButton(selection, "Đoạn đề xuất", 16, 43, 232, true);
        suggested.Enabled = false;
        AddLabel(selection, "Bắt đầu (giây)", 16, 91, 110, 18, 9, muted, false);
        AddLabel(selection, "Kết thúc (giây)", 138, 91, 110, 18, 9, muted, false);
        from.SetBounds(16, 111, 110, 26);
        to.SetBounds(138, 111, 110, 26);
        selection.Controls.AddRange(new Control[] { from, to });
        var play = TrackButton(selection, "Nghe thử", 16, 153, 110, false);
        var render = TrackButton(selection, "Xác nhận dựng", 138, 153, 110, true);
        render.BackColor = Color.FromArgb(37, 201, 134);
        render.Enabled = false;
        AddLabel(selection, "Bản dịch được tạo khi xác nhận dựng.", 16, 234, 232, 28, 9, muted, false);
        var change = TrackButton(selection, "Quay lại", 138, 196, 110, false);
        var source = TrackButton(selection, "Chọn bản thu…", 16, 196, 110, false);
        var feedback = new Label { ForeColor = muted, AutoEllipsis = true,
            Text = "Dùng bản thu tự tìm hoặc chọn tệp nhạc trên máy." };
        feedback.SetBounds(16, 232, 378, 31);
        editor.Controls.Add(feedback);

        string folder = null;
        string audio = "";
        var player = new SoundPlayer();
        var segment = new Segment { lines = new LyricLine[0], duration = track.duration };
        bool playing = false;
        var timer = new Timer { Interval = 40 };
        var playback = new Stopwatch();
        double playbackLength = 0;
        Action<double> updateCaption = position =>
        {
            var line = segment.lines.LastOrDefault(item => item.time <= position);
            string words = line == null ? "" : line.text;
            if (caption.Text != words) caption.Text = words;
            caption.Visible = words.Length > 0;
        };
        Action stop = delegate
        {
            timer.Stop();
            playback.Reset();
            played.Width = 0;
            player.Stop();
            playing = false;
            if (!play.IsDisposed) play.Text = "Nghe thử";
            updateCaption((double)from.Value);
        };
        timer.Tick += delegate
        {
            double fraction = playback.Elapsed.TotalSeconds / playbackLength;
            if (fraction >= 1) stop();
            else
            {
                played.Width = (int)(progress.Width * fraction);
                updateCaption((double)from.Value + playback.Elapsed.TotalSeconds);
            }
        };
        bool active = true;
        Action leave = delegate
        {
            active = false;
            stop();
            timer.Dispose();
            player.Dispose();
            if (folder != null)
            {
                foreach (var file in Directory.GetFiles(folder)) File.Delete(file);
                Directory.Delete(folder);
            }
        };
        FormClosedEventHandler closed = delegate { leave(); };
        FormClosed += closed;
        bool cutting = false;
        FormClosingEventHandler closing = delegate(object sender, FormClosingEventArgs args) { args.Cancel = cutting; };
        FormClosing += closing;
        Action refresh = delegate
        {
            render.Enabled = !cutting && to.Value - from.Value >= 1 && to.Value - from.Value <= 120
                && segment.lines.Any(line => line.time < (double)to.Value && !String.IsNullOrWhiteSpace(line.text));
            updateCaption((double)from.Value);
            range.Text = SegmentTime((double)from.Value) + " → " + SegmentTime((double)to.Value);
            var lines = segment.lines.Where(line => line.time >= (double)from.Value && line.time < (double)to.Value
                && !String.IsNullOrWhiteSpace(line.text));
            lyrics.Lines = lines.Select(line => TimeSpan.FromSeconds(line.time).ToString(@"mm\:ss") +
                "  " + line.text).ToArray();
            if (lyrics.TextLength == 0) lyrics.Text = "Đoạn này chưa có lời kèm mốc.";
        };
        EventHandler changeRange = delegate
        {
            stop();
            peaks = new float[0];
            waveform.Invalidate();
            refresh();
        };
        suggested.Click += delegate
        {
            to.Value = (decimal)segment.end;
            from.Value = (decimal)segment.start;
        };
        from.ValueChanged += changeRange;
        to.ValueChanged += changeRange;
        change.Click += delegate
        {
            FormClosed -= closed;
            FormClosing -= closing;
            leave();
            ShowConfirmation(track);
        };
        source.Click += delegate
        {
            using (var dialog = new OpenFileDialog { Filter = "Bản thu|*.mp3;*.wav;*.m4a;*.aac;*.flac;*.ogg;*.opus;*.webm" })
            {
                if (dialog.ShowDialog(this) != DialogResult.OK) return;
                stop();
                audio = dialog.FileName;
                peaks = new float[0];
                waveform.Invalidate();
                feedback.Text = "Bản thu: " + Path.GetFileName(audio);
            }
        };
        Func<object> cutRequest = delegate
        {
            if (folder == null)
            {
                string working = Path.Combine(Path.GetTempPath(), "vhs-preview-" + Guid.NewGuid().ToString("N"));
                Directory.CreateDirectory(working);
                folder = working;
            }
            return new { track.title, track.artist, segment.duration, segment.lines, segment.source,
                folder, audio, start = from.Value, end = to.Value };
        };
        play.Click += async delegate
        {
            if (playing) { stop(); return; }
            decimal length = to.Value - from.Value;
            if (length < 1 || length > 120)
            {
                feedback.Text = "Chọn đoạn nghe thử dài từ 1 đến 120 giây.";
                return;
            }
            cutting = true;
            render.Enabled = false;
            suggested.Enabled = false;
            play.Enabled = source.Enabled = change.Enabled = from.Enabled = to.Enabled = false;
            feedback.Text = audio.Length == 0 ? "Đang chuẩn bị bản thu tự tìm…" : "Đang cắt đoạn nghe thử…";
            try
            {
                var clip = await RunPreview<Clip>("audio", cutRequest());
                peaks = clip.peaks;
                waveform.Invalidate();
                player.SoundLocation = clip.path;
                player.Load();
                player.Play();
                playing = true;
                playbackLength = (double)length;
                playback.Restart();
                timer.Start();
                play.Text = "Dừng";
                feedback.Text = "Đang nghe đoạn " + from.Value.ToString("0.##") + "–" + to.Value.ToString("0.##") + " giây.";
            }
            catch (Exception ex) { feedback.Text = ex.Message + " Hãy thử chọn bản thu trên máy."; }
            finally
            {
                cutting = false;
                suggested.Enabled = segment.suggested;
                play.Enabled = source.Enabled = change.Enabled = from.Enabled = to.Enabled = true;
                refresh();
            }
        };
        render.Click += async delegate
        {
            stop();
            cutting = true;
            var previewControls = panel.Controls.Cast<Control>().Where(control => control.Visible).ToArray();
            foreach (var control in previewControls) control.Hide();
            var exportPage = new Panel { Dock = DockStyle.Fill, BackColor = card };
            var state = new Label { Text = "Đang chuẩn bị âm thanh, dịch lời và dựng video…",
                ForeColor = text };
            state.SetBounds(24, 65, 810, 100);
            var busy = new ProgressBar { Style = ProgressBarStyle.Marquee };
            busy.SetBounds(24, 174, 540, 8);
            AddLabel(exportPage, "04 · Xuất video", 24, 20, 540, 35, 16, text, true);
            exportPage.Controls.AddRange(new Control[] { state, busy });
            panel.Controls.Add(exportPage);
            exportPage.BringToFront();
            try
            {
                var result = await RunPreview<Clip>("export", cutRequest());
                state.Text = String.IsNullOrEmpty(result.audio_error) ? "Đã xuất video." : result.audio_error;
                var open = TrackButton(exportPage, "Mở video", 24, 208, 135, true);
                open.Click += delegate
                {
                    try { Process.Start(new ProcessStartInfo(result.path) { UseShellExecute = true }); }
                    catch (Exception ex) { state.Text = ex.Message; }
                };
            }
            catch (Exception ex) { state.Text = ex.Message; }
            finally
            {
                cutting = false;
                busy.Dispose();
                var back = TrackButton(exportPage, "Về bước xem thử", 171, 208, 160, false);
                back.Click += delegate
                {
                    exportPage.Dispose();
                    foreach (var control in previewControls) control.Show();
                    render.Focus();
                };
                back.Focus();
            }
        };
        change.Focus();
        play.Enabled = from.Enabled = to.Enabled = false;
        try
        {
            var prepared = await RunPreview<Segment>("segment", new { track.title, track.artist, track.duration });
            if (!active) return;
            segment = prepared;
            if (!String.IsNullOrEmpty(prepared.poster))
            {
                using (var stream = new MemoryStream(Convert.FromBase64String(prepared.poster)))
                using (var image = Image.FromStream(stream))
                    frame.Image = new Bitmap(image);
                caption.BackColor = Color.FromArgb(52, 38, 58);
            }
            if (prepared.suggested)
            {
                suggested.Text = "Điệp khúc · " + SegmentTime(prepared.start) + " → " + SegmentTime(prepared.end);
                suggested.Enabled = true;
            }
            else suggested.Text = "Chưa có đoạn đề xuất";
            to.Value = (decimal)prepared.end;
            from.Value = (decimal)prepared.start;
            feedback.Text = prepared.suggested
                ? "Đề xuất theo câu hát lặp lại. Nghe thử rồi chỉnh mốc nếu cần."
                : "Chỉnh mốc bắt đầu và kết thúc để chọn đoạn bạn muốn.";
        }
        catch (Exception ex)
        {
            if (active) feedback.Text = ex.Message;
        }
        finally
        {
            if (active)
            {
                refresh();
                play.Enabled = from.Enabled = to.Enabled = true;
            }
        }
    }

    static string SegmentTime(double seconds)
    {
        return TimeSpan.FromSeconds(seconds).ToString(@"mm\:ss");
    }

    async Task<T> RunPreview<T>(string mode, object request)
    {
        var launch = new ProcessStartInfo("python.exe", "-B vhs_ai.py --preview-" + mode)
        {
            WorkingDirectory = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "VHS Studio files"),
            UseShellExecute = false, CreateNoWindow = true, RedirectStandardInput = true,
            RedirectStandardOutput = true, RedirectStandardError = true,
            StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8
        };
        launch.EnvironmentVariables["PYTHONUTF8"] = "1";
        if (mode == "export")
        {
            string provider = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "VHS Studio", "modelapi.dat");
            if (File.Exists(provider))
            {
                byte[] clear = ProtectedData.Unprotect(File.ReadAllBytes(provider), null, DataProtectionScope.CurrentUser);
                var saved = new JavaScriptSerializer().Deserialize<string[]>(Encoding.UTF8.GetString(clear));
                launch.EnvironmentVariables["VHS_MODELAPI_MODEL"] = saved[0];
                launch.EnvironmentVariables["VHS_MODELAPI_KEY"] = saved[1];
            }
        }
        using (var process = Process.Start(launch))
        {
            var output = process.StandardOutput.ReadToEndAsync();
            var error = process.StandardError.ReadToEndAsync();
            var json = new JavaScriptSerializer();
            byte[] input = Encoding.UTF8.GetBytes(json.Serialize(request));
            await process.StandardInput.BaseStream.WriteAsync(input, 0, input.Length);
            process.StandardInput.Close();
            await Task.Run(() => process.WaitForExit());
            if (process.ExitCode != 0)
                throw new InvalidOperationException((await error).Trim());
            return json.Deserialize<T>(await output);
        }
    }

    sealed class LyricLine { public double time { get; set; } public string text { get; set; } }
    sealed class Clip
    {
        public string path { get; set; }
        public float[] peaks { get; set; }
        public string audio_error { get; set; }
    }
    sealed class Segment
    {
        public double start { get; set; }
        public double end { get; set; }
        public double duration { get; set; }
        public bool suggested { get; set; }
        public LyricLine[] lines { get; set; }
        public string source { get; set; }
        public string poster { get; set; }
    }

    void AddLabel(Control parent, string value, int x, int y, int width, int height, int size, Color color, bool bold)
    {
        var label = new Label { Text = value, ForeColor = color,
            Font = new Font("Segoe UI", size, bold ? FontStyle.Bold : FontStyle.Regular) };
        label.SetBounds(x, y, width, height);
        parent.Controls.Add(label);
    }
}
