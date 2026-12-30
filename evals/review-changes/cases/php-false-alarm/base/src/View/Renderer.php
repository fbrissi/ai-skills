<?php

declare(strict_types=1);

namespace App\View;

final class Renderer
{
    public function __construct(private readonly string $folder)
    {
    }

    /** @param array<string, mixed> $values */
    public function render(string $template, array $values): string
    {
        $values = $this->prepare($values);

        ob_start();
        (static function (string $file, array $values): void {
            extract($values, EXTR_SKIP);
            require $file;
        })("{$this->folder}/{$template}.php", $values);

        return (string) ob_get_clean();
    }

    private function prepare(mixed $value): mixed
    {
        return match (true) {
            is_array($value) => array_map($this->prepare(...), $value),
            is_string($value) => htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8'),
            default => $value,
        };
    }
}
