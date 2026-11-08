<?php

namespace Tests\Feature;

use Illuminate\Support\Facades\Route;
use Tests\TestCase;

class AppShellTest extends TestCase
{
    public function test_home_page_serves_the_app_shell(): void
    {
        $this->get('/')
            ->assertOk()
            ->assertSee('Monthly Money Planner')
            ->assertSee('manifest.webmanifest', false)
            ->assertSee('js/app.js', false);
    }

    public function test_page_only_loads_its_own_files_and_talks_only_to_its_own_server(): void
    {
        $this->get('/')
            ->assertSee("default-src 'self'", false)
            ->assertSee("connect-src 'self'", false)
            ->assertSee("form-action 'none'", false);
    }

    public function test_the_server_accepts_no_personal_data(): void
    {
        $this->post('/', ['amount' => 100, 'name' => 'Salary'])->assertStatus(405);
        $this->put('/', ['amount' => 100])->assertStatus(405);

        foreach (Route::getRoutes() as $route) {
            $this->assertEmpty(
                array_diff($route->methods(), ['GET', 'HEAD']),
                "Route [{$route->uri()}] accepts data. This app must stay local-first."
            );
        }
    }

    public function test_install_and_offline_files_exist(): void
    {
        foreach ([
            'manifest.webmanifest', 'sw.js', 'css/app.css',
            'js/ledger.js', 'js/backup.js', 'js/store.js', 'js/app.js',
            'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png',
        ] as $file) {
            $this->assertFileExists(public_path($file), "$file is missing");
        }

        $manifest = json_decode(file_get_contents(public_path('manifest.webmanifest')), true);
        $this->assertSame('standalone', $manifest['display']);
    }
}
