using System.Diagnostics;
using Microsoft.Extensions.FileProviders;

const string url = "http://127.0.0.1:5178"; // fixed port, so uploads are remembered
var app = WebApplication.CreateBuilder(args).Build();
var files = new ManifestEmbeddedFileProvider(typeof(Program).Assembly, "wwwroot");
app.UseDefaultFiles(new DefaultFilesOptions { FileProvider = files });
app.UseStaticFiles(new StaticFileOptions { FileProvider = files });
app.Lifetime.ApplicationStarted.Register(() =>
{
    Console.WriteLine($"Wing It is running at {url}. Close this window to quit.");
    try { Process.Start(new ProcessStartInfo(url) { UseShellExecute = true }); }
    catch { Console.WriteLine("Open that address in your browser."); }
});
app.Run(url);
